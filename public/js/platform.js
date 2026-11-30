// Platform + browser detection used for install instructions and push support.
const ua = navigator.userAgent;

export const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isAndroid = /Android/i.test(ua);
export const isMobile = isIOS || isAndroid;
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
export const isInApp = /FBAN|FBAV|Instagram|Line\/|Snapchat|TikTok|musical_ly|Twitter|LinkedInApp|Pinterest|GSA\//i.test(ua);

export function browser() {
  if (isIOS) {
    if (isInApp) return 'ios-inapp';
    if (/CriOS/.test(ua)) return 'ios-chrome';
    if (/EdgiOS/.test(ua)) return 'ios-edge';
    if (/FxiOS/.test(ua)) return 'ios-firefox';
    return 'ios-safari';
  }
  if (isAndroid) {
    if (isInApp) return 'android-inapp';
    if (/SamsungBrowser/.test(ua)) return 'android-samsung';
    if (/Firefox/.test(ua)) return 'android-firefox';
    if (/EdgA/.test(ua)) return 'android-edge';
    if (/OPR|Opera/.test(ua)) return 'android-opera';
    return 'android-chrome';
  }
  if (/Edg\//.test(ua)) return 'desktop-edge';
  if (/Firefox/.test(ua)) return 'desktop-firefox';
  if (/Chrome/.test(ua)) return 'desktop-chrome';
  if (/Safari/.test(ua)) return 'desktop-safari';
  return 'other';
}

export function iosVersion() {
  const m = ua.match(/OS (\d+)_(\d+)/);
  return m ? Number(m[1]) + Number(m[2]) / 100 : 0;
}
