// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Returns a fetch that records each request and returns the next of `responses`, or an empty
 * JSON object once they run out. A `raw` response sends its body as text, any other is
 * JSON-encoded. An Error among them is thrown.
 */
export function fakeFetch(...responses) {
  const requests = [];

  const fetch = async (url, init = {}) => {
    requests.push({
      url: String(url),
      method: init.method ?? "GET",
      headers: init.headers ?? {},
      body: init.body === undefined ? undefined : JSON.parse(init.body),
      redirect: init.redirect,
      signal: init.signal,
    });
    const next = responses.shift() ?? {};
    if (next instanceof Error) throw next;
    const { status = 200, body = {}, raw, headers = {} } = next;
    return new Response(raw ?? JSON.stringify(body), { status, headers });
  };

  return { fetch, requests };
}
