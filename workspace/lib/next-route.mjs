// Thin Request -> API-Gateway-event adapter for the Next.js route handlers.
// Business logic stays in functions/*.mjs; route files only translate.
export async function makeApiEvent(request, pathParameters = null) {
  const url = new URL(request.url);
  const headers = Object.fromEntries(request.headers.entries());
  let body = null;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const text = await request.text();
    if (text.length > 0) body = text;
  }
  const query = Object.fromEntries(url.searchParams.entries());
  return {
    httpMethod: request.method,
    path: url.pathname,
    headers,
    queryStringParameters: Object.keys(query).length > 0 ? query : null,
    pathParameters,
    body,
    isBase64Encoded: false,
  };
}

export async function invokeApiHandler(handler, event) {
  const result = await handler(event, {});
  return new Response(result.body ?? '', {
    status: result.statusCode || 500,
    headers: result.headers || {},
  });
}
