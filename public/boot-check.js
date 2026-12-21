// 載入保險（#356）：主程式沒在 15 秒內畫出畫面（檔案 404、被學校網路擋、瀏覽器太舊看不懂新語法），
// 就把「正在準備…」換成下一步說明與「重新整理」按鈕；主程式檔案載入失敗時立刻換。
// 必須是外部檔案（CSP 不允許內嵌腳本），而且只用舊語法，太舊的瀏覽器也要能執行。
(function () {
  var WAIT_MS = 15000;
  var shown = false;
  function show() {
    if (shown) return;
    var box = document.querySelector('.boot-static');
    if (!box) return; // 主程式已經畫好，靜態畫面被取代了
    shown = true;
    var wait = box.querySelector('[data-boot-wait]');
    var fail = box.querySelector('[data-boot-fail]');
    var reload = box.querySelector('[data-boot-reload]');
    if (wait) wait.hidden = true;
    if (fail) fail.hidden = false;
    if (reload) {
      reload.hidden = false;
      reload.addEventListener('click', function () {
        location.reload();
      });
    }
  }
  window.addEventListener(
    'error',
    function (e) {
      var t = e && e.target;
      if (t && t.tagName === 'SCRIPT') show();
    },
    true,
  );
  setTimeout(show, WAIT_MS);
})();
