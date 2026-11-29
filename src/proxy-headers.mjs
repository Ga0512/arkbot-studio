// Node exposes repeated Set-Cookie fields separately. Object.fromEntries()
// keeps only the last one, which can be a hosting/CDN cookie instead of ours.
export function localResponseHeaders(headers){
  const output=Object.fromEntries(headers);
  delete output['set-cookie'];delete output['content-encoding'];delete output['content-length'];
  const cookies=headers.getSetCookie().filter(value=>/^rs_session=/i.test(value)).map(value=>value.replace(/;\s*Secure(?=;|$)/gi,'').replace(/;\s*Domain=[^;]*/gi,''));
  if(cookies.length)output['set-cookie']=cookies;
  return output;
}
export function projectSessionCookie(cookie=''){
  return cookie.match(/(?:^|;\s*)(rs_session=[a-f0-9-]{36})(?=;|$)/)?.[1]||'';
}
