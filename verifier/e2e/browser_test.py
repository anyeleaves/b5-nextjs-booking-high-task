#!/usr/bin/env python3
"""Optional browser smoke test for the booking task.

Run from the repository root after installing Playwright:
    pip install -r verifier/e2e/requirements.txt
    python verifier/e2e/browser_test.py

By default it runs against ./workspace. Set WORKSPACE_DIR to test a patched copy.
If Edge is not installed, set PW_CHANNEL=chromium (and run `playwright install chromium`).
"""

import os
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
WORKSPACE = Path(os.environ.get("WORKSPACE_DIR", ROOT / "workspace")).resolve()


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def start_server():
    port = free_port()
    process = subprocess.Popen(
        ["node", "node_modules/next/dist/bin/next", "start", "-p", str(port)],
        cwd=str(WORKSPACE),
        env={
            **os.environ,
            "NODE_ENV": "production",
            "NEXT_TELEMETRY_DISABLED": "1",
        },
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    base_url = f"http://127.0.0.1:{port}"
    deadline = time.time() + 30
    while time.time() < deadline:
        if process.poll() is not None:
            stderr = process.stderr.read() if process.stderr else ""
            raise RuntimeError(
                "Next.js server exited before it was ready. "
                "Run npm install and npm run build in the workspace. "
                f"stderr: {stderr[-2000:]}"
            )
        try:
            with urllib.request.urlopen(base_url + "/api/health", timeout=2) as response:
                if response.status == 200:
                    return process, port
        except Exception:
            pass
        time.sleep(0.25)
    process.kill()
    stderr = process.stderr.read() if process.stderr else ""
    raise RuntimeError(
        "Next.js server did not become ready. Run npm install and npm run build. "
        f"stderr: {stderr[-2000:]}"
    )


def main():
    process, port = start_server()
    base_url = f"http://127.0.0.1:{port}"
    try:
        with sync_playwright() as playwright:
            channel = os.environ.get("PW_CHANNEL", "msedge")
            browser = playwright.chromium.launch(channel=channel, headless=True)
            context = browser.new_context(
                timezone_id="Asia/Shanghai",
                viewport={"width": 1280, "height": 900},
            )
            page = context.new_page()
            slot_requests = []
            page.on(
                "request",
                lambda request: slot_requests.append(request.url)
                if "/api/slots" in request.url
                else None,
            )

            page.goto(base_url + "/", wait_until="domcontentloaded")
            page.wait_for_function(
                "document.querySelectorAll('#service option').length > 0", timeout=15000
            )
            page.wait_for_timeout(700)

            page.select_option("#service", "svc_001")
            page.wait_for_timeout(300)
            page.fill("#date", "2027-01-05")
            page.wait_for_timeout(300)
            with page.expect_response(lambda response: "/api/slots" in response.url) as response_info:
                page.click("#refresh")
            response_url = response_info.value.url
            query = parse_qs(urlparse(response_url).query)
            assert query.get("date") == ["2027-01-05"], f"wrong date sent: {response_url}"
            assert query.get("tz") == ["Asia/Shanghai"], f"wrong timezone sent: {response_url}"

            page.wait_for_function(
                "document.querySelectorAll('#slots [data-slot-id]').length > 0", timeout=10000
            )
            first_ids = page.eval_on_selector_all(
                "#slots [data-slot-id]", "els => els.map(e => e.dataset.slotId)"
            )
            assert len(first_ids) == 10, f"expected first page of 10, got {len(first_ids)}"
            assert len(set(first_ids)) == len(first_ids), "first page contains duplicate slot ids"

            page.wait_for_selector("#load-more:not([hidden])", timeout=10000)
            with page.expect_response(lambda response: "/api/slots" in response.url) as _:
                page.click("#load-more")
            page.wait_for_timeout(400)
            all_ids = page.eval_on_selector_all(
                "#slots [data-slot-id]", "els => els.map(e => e.dataset.slotId)"
            )
            assert len(all_ids) > len(first_ids), "load more did not add slots"
            assert len(set(all_ids)) == len(all_ids), "load more introduced duplicate slot ids"
            assert parse_qs(urlparse(slot_requests[-1]).query).get("cursor"), "load more did not send cursor"

            # Book one available slot through the page.
            book_buttons = page.locator("#slots .book-btn:not([disabled])")
            assert book_buttons.count() > 0, "no enabled booking button found"
            booked_slot_id = book_buttons.first.evaluate(
                "el => el.closest('[data-slot-id]').dataset.slotId"
            )
            book_buttons.first.click()
            page.wait_for_function(
                "document.querySelector('#message').textContent.includes('预约成功')",
                timeout=15000,
            )
            page.wait_for_function(
                "(id) => { const el = document.querySelector(`[data-slot-id=\"${id}\"] .book-btn`); return el && el.disabled; }",
                arg=booked_slot_id,
                timeout=15000,
            )
            assert page.locator("#appointments [data-appointment-id]").count() > 0

            # Retry behavior: abort the first POST, then retry. The retry must reuse
            # the same Idempotency-Key so a server-processed first request is safe.
            keys = []

            def route_handler(route):
                request = route.request
                if request.method == "POST" and request.url.endswith("/api/appointments"):
                    keys.append(request.headers.get("idempotency-key"))
                    if len(keys) == 1:
                        route.abort()
                        return
                route.continue_()

            page.route("**/api/appointments", route_handler)
            page.locator("#slots .book-btn:not([disabled])").first.click()
            page.wait_for_selector("#retry:not([hidden])", timeout=10000)
            page.wait_for_function(
                "document.querySelector('#message').textContent.includes('网络异常')",
                timeout=10000,
            )
            page.wait_for_timeout(300)
            page.click("#retry")
            page.wait_for_function(
                "document.querySelector('#message').textContent.includes('预约成功')",
                timeout=15000,
            )
            assert len(keys) >= 2, f"expected two POST attempts, got {keys}"
            assert keys[0] and keys[0] == keys[1], f"retry changed Idempotency-Key: {keys}"

            # Stale-response race test: hold the first slots request for 2027-01-06,
            # trigger a newer 2027-01-07 query, then release the older response.
            held_routes = []

            def hold_old(route):
                url = route.request.url
                if "/api/slots" in url and "date=2027-01-06" in url and not held_routes:
                    held_routes.append(route)
                    return
                route.continue_()

            page.route("**/api/slots?*", hold_old)
            page.fill("#date", "2027-01-06")
            page.wait_for_timeout(200)
            page.click("#refresh")
            page.wait_for_timeout(400)
            assert held_routes, "old slots request was not captured"
            page.fill("#date", "2027-01-07")
            page.wait_for_timeout(200)
            with page.expect_response(
                lambda response: "/api/slots" in response.url and "date=2027-01-07" in response.url
            ):
                page.click("#refresh")
            page.wait_for_timeout(300)
            held_routes[0].continue_()
            page.wait_for_timeout(500)
            displayed = page.eval_on_selector_all(
                "#slots [data-slot-id]", "els => els.map(e => e.dataset.slotId)"
            )
            expected = page.evaluate(
                """async () => {
                    const response = await fetch('/api/slots?serviceId=svc_001&date=2027-01-07&tz=Asia%2FShanghai&limit=10');
                    const data = await response.json();
                    return (data.items || []).map((item) => item.id);
                }"""
            )
            assert displayed == expected, (
                f"stale response overwrote the newer date's slots: displayed={displayed[:3]} "
                f"expected={expected[:3]}"
            )

            screenshot = os.environ.get("SCREENSHOT_PATH")
            if screenshot:
                page.screenshot(path=screenshot, full_page=True)

            browser.close()
        print("PASS browser smoke test")
        print("  date sent:", query.get("date", [None])[0])
        print("  page slot ids:", len(all_ids), "unique:", len(set(all_ids)))
        print("  retry keys equal:", bool(keys[0] and keys[0] == keys[1]))
    finally:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"FAIL browser smoke test: {exc}", file=sys.stderr)
        raise
