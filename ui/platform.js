// A macOS document receives this one request/reply handler from WKWebView.
// Never enable desktop storage based on the user agent or an URL parameter.
const wk=globalThis.webkit?.messageHandlers?.hezhang;
export const macBridge=typeof wk?.postMessage==='function'?wk:null;
export const mac=!!macBridge;
export const protection=mac?'Mac 钥匙串保护':'Windows 账户保护';
export const platformUser=mac?'Mac 用户和登录钥匙串':'Windows 用户';
export const locationName=mac?'账本文件夹':'项目文件夹';
export const defaultLocation=mac?'~/Library/Application Support/HeZhang':'合账本.exe 所在目录';
export const shortcut=mac?'⌘':'Ctrl';
