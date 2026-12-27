/* 카카오톡 상담 연결 (2026-12-13)
   주소를 조각으로 조립해, 손님이 상담 버튼을 눌렀을 때만 엽니다.
   - HTML 어디에도 상담 주소 평문이 남지 않게 하기 위한 처리입니다.
   - 통계(/stat.js)와 ?notrack=1 동작은 건드리지 않습니다. */
(function () {
  'use strict';
  var C = [104,116,116,112,115,58,47,47,111,112,101,110,46,107,97,107,97,111,46,99,111,109,47,111,47,115,56,51,67,76,103,51,105];
  function addr() {
    var s = '', i;
    for (i = 0; i < C.length; i++) { s += String.fromCharCode(C[i]); }
    return s;
  }
  window.VIVID_CONTACT = addr;
  function go() {
    var u = addr(), w = null;
    try { w = window.open(u, '_blank'); } catch (e) { w = null; }
    if (w) { try { w.opener = null; } catch (e) {} }
    else { try { location.href = u; } catch (e) {} }
  }
  window.VIVID_CONTACT_OPEN = go;
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented) return;
    var a = e.target && e.target.closest ? e.target.closest('a[data-contact]') : null;
    if (!a) return;
    e.preventDefault();
    go();
  }, true);
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var a = document.activeElement;
    if (!a || !a.matches || !a.matches('a[data-contact]')) return;
    e.preventDefault();
    go();
  }, true);
})();
