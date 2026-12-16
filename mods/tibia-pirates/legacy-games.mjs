/** Camp matches retain their DB authority. Account Games use world profile reservations. */
export function preserveCampGames(app, camp) {
  const handlers = app.server.listeners('request');
  if (handlers.length !== 1) throw Error('Expected one Pirates request handler.');
  const [handleWorldRequest] = handlers;
  app.server.removeListener('request', handleWorldRequest);
  app.server.on('request', (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname.replace(/^\/pirates(?=\/)/, '');
    const match = /^\/matches\/([a-f0-9]{32})\/api\//.exec(path);
    const campMatch = match && !app.authority.records.has(match[1]);
    const campArcade = path.startsWith('/arcade/') && !/(?:^|;\s*)tw_pirates_game=[^;\s]+/.test(req.headers.cookie ?? '');

    if (campMatch || campArcade || path === '/profile' || path === '/health') {
      req.url = path + url.search;
      camp.server.emit('request', req, res);
    } else {
      handleWorldRequest(req, res);
    }
  });
}
