'use client';

import { useEffect, useRef, useState } from 'react';
import { ApiError, createApiClient } from '../lib/api-client.mjs';

const api = createApiClient();

function formatTime(iso, endIso, timeZone) {
  const zone = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const formatter = new Intl.DateTimeFormat('zh-CN', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const start = formatter.format(new Date(iso));
  if (!endIso) return start;
  return `${start}–${formatter.format(new Date(endIso))}`;
}

export default function BookingPage() {
  const [services, setServices] = useState([]);
  const [serviceId, setServiceId] = useState('svc_001');
  const [date, setDate] = useState('2027-01-05');
  const [timezone, setTimezone] = useState('');
  const [slots, setSlots] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [appointments, setAppointments] = useState([]);
  const [message, setMessage] = useState('');
  const [messageKind, setMessageKind] = useState('');
  const [retryVisible, setRetryVisible] = useState(false);
  const [pendingBooking, setPendingBooking] = useState(null);
  const [token, setToken] = useState('demo-token-user1');
  const initialized = useRef(false);

  async function fetchSlots({ serviceId: sid, date: selectedDate, tz, append = false, cursor } = {}) {
    try {
      const data = await api.listSlots({
        serviceId: sid,
        date: selectedDate,
        tz,
        cursor,
        limit: 10,
      });
      const incoming = data.items || [];
      // BUG (exercise): the initial page appends whatever the API returns; the
      // client also omits the cursor, so load-more repeats the first page.
      setSlots((previous) => (append ? previous.concat(incoming) : incoming));
      setNextCursor(data.nextCursor || null);
    } catch (error) {
      setMessage(`加载时段失败：${error.message}`);
      setMessageKind('error');
    }
  }

  async function loadAppointments() {
    const currentToken = token.trim();
    if (!currentToken) {
      setAppointments([]);
      return;
    }
    try {
      const data = await api.listAppointments({ token: currentToken });
      setAppointments(data.items || []);
    } catch (error) {
      setMessage(`加载预约失败：${error.message}`);
      setMessageKind('error');
    }
  }

  async function handleRefresh() {
    await fetchSlots({ serviceId, date, tz: timezone, append: false });
    await loadAppointments();
  }

  async function handleBook(slotId) {
    const currentToken = token.trim();
    if (!currentToken) {
      setMessage('请填写演示 token。');
      setMessageKind('error');
      return;
    }

    // BUG (exercise): every call (including the retry button) generates a new key.
    const idempotencyKey = crypto.randomUUID();
    setMessage('正在预约…');
    setMessageKind('');

    try {
      const data = await api.createAppointment({
        slotId,
        token: currentToken,
        idempotencyKey,
      });
      setPendingBooking(null);
      setRetryVisible(false);
      setMessage(`预约成功：${data.appointment.id}`);
      setMessageKind('success');
      await handleRefresh();
    } catch (error) {
      if (error instanceof ApiError) {
        setPendingBooking(null);
        setRetryVisible(false);
        setMessage(`预约失败：${error.message}`);
        setMessageKind('error');
        await fetchSlots({ serviceId, date, tz: timezone, append: false });
      } else {
        // BUG (exercise): only the slot is remembered; the key is lost.
        setPendingBooking({ slotId });
        setRetryVisible(true);
        setMessage('网络异常，请点击重试。');
        setMessageKind('error');
      }
    }
  }

  async function handleLoadMore() {
    await fetchSlots({
      serviceId,
      date,
      tz: timezone,
      append: true,
      cursor: nextCursor,
    });
  }

  async function handleCancel(id) {
    try {
      await api.cancelAppointment({ id, token: token.trim() });
      setMessage('已取消预约。');
      setMessageKind('success');
      await handleRefresh();
    } catch (error) {
      setMessage(`取消失败：${error.message}`);
      setMessageKind('error');
    }
  }

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    setTimezone(tz);
    (async () => {
      try {
        const serviceData = await api.listServices({ sort: 'name_asc' });
        const items = serviceData.items || [];
        setServices(items);
        const sid = items.some((service) => service.id === 'svc_001')
          ? 'svc_001'
          : items[0]?.id || '';
        setServiceId(sid);
        await fetchSlots({ serviceId: sid, date: '2027-01-05', tz, append: false });
        const appointmentData = await api.listAppointments({ token: 'demo-token-user1' });
        setAppointments(appointmentData.items || []);
      } catch (error) {
        setMessage(`加载失败：${error.message}`);
        setMessageKind('error');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main className="app">
      <header className="hero">
        <p className="eyebrow">Next.js booking app</p>
        <h1>在线预约</h1>
        <p className="sub">按你所在时区查看服务时段并预约。</p>
      </header>

      <section className="panel" aria-labelledby="slots-heading">
        <div className="row">
          <label>
            服务
            <select
              id="service"
              value={serviceId}
              onChange={(event) => setServiceId(event.target.value)}
            >
              {services.map((service) => (
                <option value={service.id} key={service.id}>
                  {service.name}（¥{(service.priceCents / 100).toFixed(0)}）
                </option>
              ))}
            </select>
          </label>
          <label>
            日期
            <input
              id="date"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
          <button id="refresh" type="button" onClick={handleRefresh}>
            查询时段
          </button>
        </div>
        <p className="tz">
          当前时区：<span id="timezone">{timezone}</span>
        </p>
        <div id="message" className="message" data-kind={messageKind} role="status" aria-live="polite">
          {message}
        </div>
        <button id="retry" type="button" hidden={!retryVisible} onClick={() => pendingBooking && handleBook(pendingBooking.slotId)}>
          重试
        </button>
        <div id="slots" className="slots" aria-live="polite">
          {slots.length === 0 ? (
            <p className="empty">没有找到时段。</p>
          ) : (
            slots.map((slot, index) => {
              const service = services.find((item) => item.id === slot.serviceId);
              const price = service ? ` · ¥${(service.priceCents / 100).toFixed(0)}` : '';
              return (
                <article className="slot" data-slot-id={slot.id} key={`${slot.id}-${index}`}>
                  <div className="slot__time">{formatTime(slot.startUtc, slot.endUtc, timezone)}</div>
                  <div className="slot__meta">
                    {slot.available ? `可预约${price}` : `已约满${price}`}
                  </div>
                  <button
                    type="button"
                    className="book-btn"
                    disabled={!slot.available}
                    onClick={() => handleBook(slot.id)}
                  >
                    预约
                  </button>
                </article>
              );
            })
          )}
        </div>
        <button id="load-more" type="button" hidden={!nextCursor} onClick={handleLoadMore}>
          加载更多
        </button>
      </section>

      <section className="panel" aria-labelledby="appointments-heading">
        <h2 id="appointments-heading">我的预约</h2>
        <div id="appointments" className="appointments" aria-live="polite">
          {appointments.length === 0 ? (
            <p className="empty">暂无预约记录。</p>
          ) : (
            appointments.map((appointment) => (
              <article className="appointment" data-appointment-id={appointment.id} key={appointment.id}>
                <div className="appointment__title">
                  {appointment.serviceName || '预约'} ·{' '}
                  {formatTime(appointment.startUtc, appointment.endUtc, timezone)}
                </div>
                <div className="appointment__status">
                  {appointment.status === 'confirmed' ? '已确认' : '已取消'}
                </div>
                {appointment.status === 'confirmed' ? (
                  <button type="button" className="cancel-btn" onClick={() => handleCancel(appointment.id)}>
                    取消
                  </button>
                ) : null}
              </article>
            ))
          )}
        </div>
      </section>

      <footer className="footer">
        <label>
          演示 token
          <input
            id="token"
            type="text"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            size={24}
          />
        </label>
      </footer>
    </main>
  );
}
