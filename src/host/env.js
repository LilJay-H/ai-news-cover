// 运行环境与宿主能力：全项目只在这一处读取编译开关与宿主特征。
// 创意工坊构建（__WORKSHOP__）下整段本机地址在打包时直接由三元表达式消掉，产物不含任何本机地址。
export const IS_WEB = typeof __WEB__ !== 'undefined' && __WEB__;
export const IS_WORKSHOP = typeof __WORKSHOP__ !== 'undefined' && __WORKSHOP__;
export const IS_PLASH = document.documentElement.classList.contains('plash');
/** 自带桌面宿主（Setup.exe 装好的程序）：网页映射在 https://ai-news-cover.localhost/ */
// 创意工坊构建里整段消掉（产物不能出现本机地址）
export const IS_DESKTOP_HOST = typeof __WORKSHOP__ !== 'undefined' && __WORKSHOP__ ? false : location.hostname === 'ai-news-cover.localhost';

export const HOST = {
  isWeb: IS_WEB,
  isWorkshop: IS_WORKSHOP,
  isPlash: IS_PLASH,
  isDesktopHost: IS_DESKTOP_HOST,
  helperBase: typeof __WORKSHOP__ !== 'undefined' && __WORKSHOP__ ? '' : 'http://127.0.0.1:' + (typeof __HELPER_PORT__ !== 'undefined' ? __HELPER_PORT__ : 47821),
  canOpenLink: !IS_WORKSHOP,
  useLocalHelper: !IS_WORKSHOP && !IS_PLASH && !IS_WEB,
  centeredStage: IS_PLASH || IS_WEB,
  mirrorLayout: IS_PLASH,
};

if (IS_WORKSHOP) {
  document.documentElement.dataset.links = 'off';
}
