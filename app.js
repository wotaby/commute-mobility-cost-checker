/* BL-053 通学・通勤モビリティ実質総コスト＆青切符防衛チェッカー (client-side, no external deps) */
(function (root) {
  'use strict';
  var STORAGE_KEY = 'bl053_commute_mobility_v1';
  var WEEKS_PER_MONTH = 52 / 12;

  var DEFAULTS = {
    months: 48, oneWayMin: 15, daysPerWeek: 5,
    parkingMonthly: 0, insuranceYearly: 4000,
    buyPrice: 120000, buyRegistration: 600, batteryCost: 35000,
    subMonthly: 3490, subShipping: 8000, subInitialFee: 0,
    shareService: 'luup', luupBase: 50, luupPerMin: 25,
    nollPer10: 120, helloFirst30: 160, helloPer15: 160,
    mopedPrice: 150000, mopedFuelMonthly: 1500, mopedVoluntaryYearly: 12000,
    mopedTax: 2000, jibai12: 7730, jibai24: 9630, jibai36: 11480,
    passMonthly: 10000
  };

  function num(v, d) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    if (!isFinite(n) || n < 0) return d === undefined ? 0 : d;
    return n;
  }
  function yen(n) {
    if (!isFinite(n)) return '0円';
    return Math.round(n).toLocaleString('ja-JP') + '円';
  }
  function norm(input) {
    var o = {}, k;
    for (k in DEFAULTS) {
      o[k] = (typeof DEFAULTS[k] === 'string') ? (input && input[k] ? String(input[k]) : DEFAULTS[k])
        : num(input ? input[k] : undefined, DEFAULTS[k]);
    }
    o.months = Math.max(1, Math.round(o.months));
    o.daysPerWeek = Math.min(7, o.daysPerWeek);
    return o;
  }
  function ridesPerMonth(o) { return o.daysPerWeek * 2 * WEEKS_PER_MONTH; }

  function sharePerRide(o) {
    var m = o.oneWayMin;
    if (o.shareService === 'noll') return Math.ceil(m / 10) * o.nollPer10;
    if (o.shareService === 'hello') return o.helloFirst30 + Math.ceil(Math.max(0, m - 30) / 15) * o.helloPer15;
    return m <= 0 ? 0 : o.luupBase + o.luupPerMin * m;
  }
  function jibaisekiTotal(o) {
    var rem = o.months, total = 0, n36 = Math.floor(rem / 36);
    total += n36 * o.jibai36; rem -= n36 * 36;
    if (rem > 0) total += rem <= 12 ? o.jibai12 : (rem <= 24 ? o.jibai24 : o.jibai36);
    return total;
  }

  function compute(input) {
    var o = norm(input), M = o.months, y = M / 12;
    var rpm = ridesPerMonth(o);
    var ins = o.insuranceYearly * y;
    var park = o.parkingMonthly * M;
    var routes = [];

    var battery = M > 36 ? o.batteryCost : 0;
    routes.push({ id: 'buy', name: '電動アシスト自転車 購入',
      total: o.buyPrice + o.buyRegistration + battery + park + ins,
      note: '本体＋防犯登録' + (battery ? '＋バッテリー交換' : '') + '＋駐輪場＋自転車保険' });
    routes.push({ id: 'sub', name: '電動アシスト自転車 サブスク',
      total: o.subMonthly * M + o.subShipping + o.subInitialFee + park + ins,
      note: '月額×期間＋往復配送料等＋駐輪場＋自転車保険' });
    var perRide = sharePerRide(o);
    routes.push({ id: 'share', name: 'シェアサイクル（' + ({ luup: 'LUUP', noll: 'NOLL', hello: 'HELLO CYCLING' }[o.shareService] || 'LUUP') + '）',
      total: perRide * rpm * M + ins,
      note: '1回' + yen(perRide) + '×月' + (Math.round(rpm * 10) / 10) + '回×期間＋自転車保険', perRide: perRide });
    var tax = o.mopedTax * Math.ceil(M / 12);
    var jb = jibaisekiTotal(o);
    routes.push({ id: 'moped', name: '原付・新基準原付',
      total: o.mopedPrice + tax + jb + o.mopedFuelMonthly * M + o.mopedVoluntaryYearly * y + park,
      note: '車両＋軽自動車税＋自賠責＋燃料＋任意保険＋駐輪場', tax: tax, jibai: jb });
    routes.push({ id: 'pass', name: '電車・バス定期券',
      total: o.passMonthly * M, note: '定期代×期間' });

    routes.forEach(function (r) { r.monthly = r.total / M; });
    var ranked = routes.slice().sort(function (a, b) { return a.total - b.total; });
    ranked.forEach(function (r, i) { r.rank = i + 1; r.best = i === 0; });

    // purchase vs subscription breakeven (months)
    var fixedBuy = o.buyPrice + o.buyRegistration;
    var diffMonthly = o.subMonthly;
    var breakeven = null;
    if (diffMonthly > 0) {
      var m = Math.ceil((fixedBuy - o.subShipping - o.subInitialFee) / diffMonthly);
      breakeven = Math.max(1, m);
    }
    return { input: o, routes: routes, ranked: ranked, best: ranked[0], breakeven: breakeven,
      alerts: alerts(o, routes, rpm, perRide), ridesPerMonth: rpm };
  }

  function alerts(o, routes, rpm, perRide) {
    var a = [], byId = {};
    routes.forEach(function (r) { byId[r.id] = r; });
    var shareMonthly = perRide * rpm;
    if (o.oneWayMin > 30 || (o.daysPerWeek >= 5 && (byId.share.total > byId.buy.total || byId.share.total > byId.pass.total))) {
      a.push({ id: 'share', level: 'danger', title: 'シェアサイクル高騰警告',
        text: '片道' + o.oneWayMin + '分・週' + o.daysPerWeek + '日だと月約' + yen(shareMonthly) + '。' +
          (byId.share.total > byId.buy.total ? '購入より' + yen(byId.share.total - byId.buy.total) + '高く、' : '') +
          'LUUP東京は2026年9月改定で基本50円＋25円/分。30分超の毎日利用は購入・定期券の方が安くなりやすいです。' });
    }
    a.push({ id: 'ticket', level: 'warn', title: '2026年4月施行 自転車青切符（16歳以上）',
      text: 'ながらスマホ（保持）12,000円／信号無視・通行区分違反（逆走等）6,000円／無灯火・一時不停止・遵守事項違反（傘差し・イヤホン等）5,000円。' +
        '例：無灯火5,000円は月額サブスク約' + (o.subMonthly ? (Math.round(5000 / o.subMonthly * 10) / 10) : '-') + 'か月分に相当。オートライトの確認をおすすめします。' });
    a.push({ id: 'sub', level: 'warn', title: 'サブスク解約違約金・配送料の見落とし',
      text: '月額表示のほかに往復配送料（目安' + yen(o.subShipping) + '）や年契約の途中解約精算が発生する場合があります。契約条件を必ず確認してください。' });
    a.push({ id: 'parking', level: o.parkingMonthly === 0 || o.insuranceYearly === 0 ? 'danger' : 'info', title: '駐輪場代・自転車保険の抜け漏れ',
      text: '駐輪場代 月' + yen(o.parkingMonthly) + '／自転車保険 年' + yen(o.insuranceYearly) + 'で計算中。' +
        '自治体の条例で自転車保険の加入が義務化されている地域があります。お住まいの自治体で確認してください。' +
        ((o.parkingMonthly === 0 || o.insuranceYearly === 0) ? '（0円入力のため実費が漏れていないか注意）' : '') });
    return a;
  }

  function checklist(res) {
    var o = res.input;
    var L = ['【通学・通勤モビリティ 購入・契約前チェックリスト】',
      '□ 利用予定期間は' + o.months + 'ヶ月で合っている（卒業・転勤時期を確認）',
      '□ 最安ルートは「' + res.best.name + '」（' + yen(res.best.total) + '／月換算' + yen(res.best.monthly) + '）',
      '□ 購入 vs サブスクの損益分岐は約' + (res.breakeven || '-') + 'ヶ月',
      '□ サブスクの配送料・事務手数料・解約違約金を契約書で確認した',
      '□ 駐輪場（月額・空き）を確保した',
      '□ 自治体の自転車保険加入義務条例を確認し、保険に加入した',
      '□ オートライト／前照灯・ベル・ブレーキを点検した（青切符5,000円回避）',
      '□ 運転中のスマホ保持・イヤホン・傘差しをしない（12,000円等）',
      '□ 原付なら自賠責・任意保険（ファミリーバイク特約）・ヘルメット代を確認した',
      '※価格はすべて参考目安（2026年12月時点）。公式情報で最終確認してください。'];
    return L.join('\n');
  }

  var api = { DEFAULTS: DEFAULTS, STORAGE_KEY: STORAGE_KEY, compute: compute, checklist: checklist,
    sharePerRide: function (i) { return sharePerRide(norm(i)); }, jibaisekiTotal: function (i) { return jibaisekiTotal(norm(i)); }, yen: yen, norm: norm };

  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  root.BL053 = api;

  // ---------- UI ----------
  if (typeof document === 'undefined') return;
  var FIELDS = [
    ['months', '利用予定期間（ヶ月）', 'sel:6,12,24,36,48'], ['oneWayMin', '片道乗車時間（分）'], ['daysPerWeek', '週あたり往復日数'],
    ['parkingMonthly', '駐輪場代（月額・円）'], ['insuranceYearly', '自転車保険（年額・円）'],
    ['buyPrice', '購入価格（円）', 'preset'], ['buyRegistration', '防犯登録等（円）', 'preset'], ['batteryCost', 'バッテリー交換（37ヶ月以上・円）', 'preset'],
    ['subMonthly', 'サブスク月額（円）', 'preset'], ['subShipping', 'サブスク往復配送料等（円）', 'preset'],
    ['luupBase', 'LUUP基本料金（円）', 'preset'], ['luupPerMin', 'LUUP分単価（円/分）', 'preset'],
    ['nollPer10', 'NOLL 10分あたり（円）', 'preset'], ['helloFirst30', 'HELLO 最初の30分（円）', 'preset'], ['helloPer15', 'HELLO 以降15分ごと（円）', 'preset'],
    ['mopedPrice', '原付 車両価格（円）', 'preset'], ['mopedFuelMonthly', '原付 燃料代（月・円）', 'preset'], ['mopedVoluntaryYearly', '原付 任意保険（年・円）', 'preset'],
    ['mopedTax', '軽自動車税（年・円）', 'preset'], ['jibai12', '自賠責12ヶ月（円）', 'preset'], ['jibai24', '自賠責24ヶ月（円）', 'preset'], ['jibai36', '自賠責36ヶ月（円）', 'preset'],
    ['passMonthly', '定期券 月額（円）', 'preset']
  ];
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function load() { try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; } catch (e) { return {}; } }
  function save(s) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } }
  var state = load();

  function build() {
    var f = document.getElementById('fields'); if (!f) return;
    var h = '';
    FIELDS.forEach(function (x) {
      var v = state[x[0]] !== undefined ? state[x[0]] : DEFAULTS[x[0]];
      h += '<label>' + esc(x[1]) + (x[2] === 'preset' ? ' <span class="badge">参考目安（2026年12月時点）</span>' : '') +
        '<input type="number" min="0" inputmode="numeric" data-k="' + x[0] + '" value="' + esc(v) + '"></label>';
    });
    h += '<label>シェアサイクル事業者<select data-k="shareService">' +
      [['luup', 'LUUP'], ['noll', 'NOLL（ドコモ・バイクシェア）'], ['hello', 'HELLO CYCLING']].map(function (p) {
        return '<option value="' + p[0] + '"' + ((state.shareService || 'luup') === p[0] ? ' selected' : '') + '>' + p[1] + '</option>';
      }).join('') + '</select></label>';
    f.innerHTML = h;
    f.addEventListener('input', function (e) {
      var k = e.target.getAttribute('data-k'); if (!k) return;
      state[k] = e.target.value; save(state); render();
    });
  }
  function render() {
    var r = compute(state), out = document.getElementById('result'); if (!out) return;
    var h = '<h2>5ルート 実質総コスト ランキング（' + r.input.months + 'ヶ月）</h2><ol class="rank">';
    r.ranked.forEach(function (x) {
      h += '<li class="' + (x.best ? 'best' : '') + '"><b>' + esc(x.name) + '</b>' + (x.best ? ' <span class="best-badge">最安</span>' : '') +
        '<div>総額 ' + yen(x.total) + '／月換算 ' + yen(x.monthly) + '</div><small>' + esc(x.note) + '</small></li>';
    });
    h += '</ol><p>購入 vs サブスク 損益分岐：約 <b>' + (r.breakeven === null ? '-' : r.breakeven) + 'ヶ月</b>以上乗るなら購入が有利</p><h2>トラップ自動アラート</h2>';
    r.alerts.forEach(function (a) { h += '<div class="alert ' + a.level + '"><b>' + esc(a.title) + '</b><p>' + esc(a.text) + '</p></div>'; });
    out.innerHTML = h;
    var cl = document.getElementById('checklist'); if (cl) cl.textContent = checklist(r);
  }
  document.addEventListener('DOMContentLoaded', function () {
    build(); render();
    var c = document.getElementById('copy');
    if (c) c.addEventListener('click', function () {
      var t = document.getElementById('checklist').textContent;
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { c.textContent = 'コピーしました'; });
      else { var ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); c.textContent = 'コピーしました'; }
    });
    var rs = document.getElementById('reset');
    if (rs) rs.addEventListener('click', function () { state = {}; save(state); build(); render(); });
  });
})(typeof window !== 'undefined' ? window : globalThis);
