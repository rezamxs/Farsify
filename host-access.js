// دسترسی به سرویس‌های ترجمه (host_permissions داخل manifest)
// HostAccess module. Interface: createHostAccess({ permissions, origins })
//   check()            -> Promise<boolean>  are all `origins` granted?
//   requestFromClick() -> Promise<boolean>  asks the user for them if they are not granted yet
// Chrome grants host_permissions at install. Firefox before 127 treats Manifest V3
// host_permissions as optional and does not grant them at install, so without asking, the
// background's requests to the translation APIs fail. Only origins already declared in
// manifest.json are ever requested.
// `permissions` is browser.permissions / chrome.permissions (or a fake in tests).
(function (root) {
  function createHostAccess({ permissions, origins }) {
    const wanted = { origins: [...origins] };
    let granted = null; // null = not checked yet

    async function check() {
      if (!wanted.origins.length) return (granted = true);
      try {
        granted = !!(await permissions.contains(wanted));
      } catch (e) {
        granted = false;
      }
      return granted;
    }

    // باید مستقیم (بدون await قبلی) از رویداد کلیک کاربر صدا زده شود: فایرفاکس پنجره‌ی اجازه را
    // فقط هنگام پردازش ورودی کاربر نشان می‌دهد و هر await قبل از آن این حالت را از بین می‌برد.
    function requestFromClick() {
      if (granted === true || !wanted.origins.length) return Promise.resolve(true);
      let pending;
      try {
        pending = permissions.request(wanted);
      } catch (e) {
        return Promise.resolve(false);
      }
      return Promise.resolve(pending).then(
        (ok) => (granted = !!ok),
        () => false
      );
    }

    return { check, requestFromClick };
  }

  const api = { createHostAccess };
  root.FarsifyHostAccess = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
