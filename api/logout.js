const { clearCookie, SECURITY_HEADERS } = require('../lib/auth');

module.exports = (req, res) => {
  Object.entries(SECURITY_HEADERS).forEach(([k, v]) => res.setHeader(k, v));
  res.setHeader('Set-Cookie', clearCookie());
  res.statusCode = 303;
  res.setHeader('Location', '/login');
  res.end();
};
