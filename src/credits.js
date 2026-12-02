// The desk sends the same bare spelling for a reservation and a verified PR.
// Callers choose the formatter for the source that supplied the name.
const login = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i;
const isLogin = value => typeof value === 'string' && login.test(value);
const isDeskHandle = value => typeof value === 'string' && value.startsWith('~') && isLogin(value.slice(1));

export const githubName = value => isLogin(value) ? '@' + value : '';
export const reservationName = value => isLogin(value) || isDeskHandle(value) ? value : '';
export const deskCreditName = value => isDeskHandle(value) ? value : githubName(value);

export function panelName(panel) {
  const github = panel.githubAuthor;
  if (Number.isSafeInteger(github?.id) && github.id > 0 && isLogin(github.login)) return githubName(github.login);
  return panel.author === 'unknown' ? '' : reservationName(panel.author);
}

export function panelByline(panel) {
  const name = panelName(panel);
  return name ? 'By ' + name : 'Builder unrecorded';
}
export const placedBy = name => name ? 'Placed by ' + name : 'Placed · builder unrecorded';

export function profileUrl(panel) {
  const name = panelName(panel);
  if (name.startsWith('@')) return 'https://github.com/' + name.slice(1);
  if (name.startsWith('~')) return 'https://loopfunder.com/help-build/shader-wall/by/' + name;
  return null;
}
