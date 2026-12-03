/**
 * 流媒体地区解锁查询面板 — Loon Generic Script(面板脚本)
 *
 * 由 Muse 开发,配合「出口IP信息」插件(IP-Info.plugin)使用。
 *
 * 检测当前出口(或长按指定节点)对主流流媒体的解锁情况:
 * Netflix / Disney+ / YouTube Premium / ChatGPT / TikTok / Max / Hulu / Prime Video
 *
 * 判定说明:
 * - ✅ 解锁:服务可正常访问。Netflix 以指定影片页能否打开判定;
 *   ChatGPT 以 api.openai.com/v1/models 返回 401(可达)判定;
 *   TikTok / YouTube Premium / Disney+ 会一并显示服务方识别到的地区。
 * - ❌ 未解锁:服务明确提示该地区不可用。
 * - ⚠️ 失败:请求超时、被风控拦截或页面结构变化,无法判定——不等于未解锁。
 *
 * 显示格式:横排表格(服务商/状态/地区),8 个服务拆成两张表(每张 4 个),
 * 手机上一张表刚好放得下。已解锁的服务都显示地区:能从服务方拿到地区的
 * 用服务方识别的地区,拿不到的用出口 IP 的归属地(服务方就是按出口 IP
 * 判断地区的,两者一致)。
 *
 * 用法:在仪表盘长按某个节点或策略,选择本脚本运行 -> 查询该节点的解锁情况;
 *       直接从脚本列表运行 -> 查询当前默认出口。
 * 注意:本脚本不设 cron 定时任务(频繁请求流媒体站可能触发风控),按需手动运行。
 *
 * 返回格式同时带 Loon 的 htmlMessage 与通用 content/icon 字段。
 */

var NODE = null;

try {
  if (typeof $environment !== "undefined" && $environment.params && $environment.params.node) {
    NODE = $environment.params.node;
  }
} catch (e) {}

function flagEmoji(cc) {
  if (!cc || cc.length !== 2) return "🌐";
  cc = cc.toUpperCase();
  return String.fromCodePoint(0x1f1e6 + cc.charCodeAt(0) - 65, 0x1f1e6 + cc.charCodeAt(1) - 65);
}

// ---- 表格用短状态与地区 ----
function shortState(state) {
  if (state === "ok") return "✅ 解锁";
  if (state === "no") return "❌ 未解锁";
  return "⚠️ 失败";
}

// 已解锁才显示地区:以出口 IP 归属地为准(服务方就是按出口 IP 判断地区的),
// 服务方页面里解析出的地区只在拿不到出口归属地时才作备用——页面里的
// locale/gl 等字段常有默认值(如 US),先匹配到默认值会把地区带偏。
function regionText(r, exitInfo) {
  if (!r || r.state !== "ok") return "";
  var cc = (exitInfo && exitInfo.countryCode) || r.region || "";
  if (!cc) return "";
  return "[" + cc.toUpperCase() + "]";
}

// ---- 等宽对齐(纯文本 content 用):中文/Emoji 算 2,拉丁字母算 1 ----
function displayWidth(str) {
  var w = 0;
  for (var i = 0; i < str.length; i++) {
    var code = str.charCodeAt(i);
    // Emoji 代理对算 2
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      var next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) { w += 2; i++; continue; }
    }
    // 变体选择符/零宽连接符不占宽
    if (code === 0xfe0f || code === 0x200d) continue;
    // CJK 及全角字符算 2
    if ((code >= 0x1100 && code <= 0x115f) || code === 0x2329 || code === 0x232a ||
        (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) ||
        (code >= 0xac00 && code <= 0xd7a3) ||
        (code >= 0xf900 && code <= 0xfaff) ||
        (code >= 0xfe30 && code <= 0xfe4f) ||
        (code >= 0xff00 && code <= 0xff60) ||
        (code >= 0xffe0 && code <= 0xffe6)) {
      w += 2;
    } else {
      w += 1;
    }
  }
  return w;
}

function padTo(str, width) {
  var w = displayWidth(str);
  var pad = width - w;
  if (pad <= 0) return str;
  var spaces = "";
  for (var i = 0; i < pad; i++) spaces += " ";
  return str + spaces;
}

function buildTextRow(cells, widths) {
  var parts = [];
  for (var i = 0; i < cells.length; i++) {
    parts.push(padTo(cells[i], widths[i]));
  }
  return parts.join("  ");
}

// ---- HTML 表格(点进面板后显示,字体颜色生效) ----
function htmlTable(group, results, exitInfo) {
  var html = '<table style="font-family: Menlo, Consolas, monospace; font-size: 14px; line-height: 1.9; border-collapse: collapse;">';
  var i, s, r, color;
  // 服务商行
  html += '<tr><td style="color:#888;">服务商:</td>';
  for (i = 0; i < group.length; i++) {
    html += '<td style="padding: 0 8px;">' + group[i].short + '</td>';
  }
  html += '</tr>';
  // 状态行
  html += '<tr><td style="color:#888;">状态:</td>';
  for (i = 0; i < group.length; i++) {
    s = group[i];
    r = results[s.key] || { state: "unknown" };
    color = r.state === "ok" ? "#2B8A3E" : r.state === "no" ? "#E03131" : "#F08C00";
    html += '<td style="padding: 0 8px; color:' + color + '; font-weight:600;">' + shortState(r.state) + '</td>';
  }
  html += '</tr>';
  // 地区行
  html += '<tr><td style="color:#888;">地区:</td>';
  for (i = 0; i < group.length; i++) {
    s = group[i];
    r = results[s.key] || { state: "unknown" };
    html += '<td style="padding: 0 8px; color:#0B7285;">' + regionText(r, exitInfo) + '</td>';
  }
  html += '</tr></table>';
  return html;
}

function finish(results, exitInfo, anyChecked) {
  // ---- 纯文本表格(等宽对齐) ----
  var textLines = [];
  if (exitInfo) {
    textLines.push("🖥 出口IP:" + exitInfo.ip + " " + flagEmoji(exitInfo.countryCode) + " " + exitInfo.country);
  }
  if (NODE) textLines.push("🚀 节点:" + NODE);
  var groups = [SERVICES.slice(0, 4), SERVICES.slice(4, 8)];
  for (var g = 0; g < groups.length; g++) {
    var group = groups[g];
    var rowService = ["服务商:"];
    var rowStatus = ["状态:"];
    var rowRegion = ["地区:"];
    for (var i = 0; i < group.length; i++) {
      var s = group[i];
      var r = results[s.key] || { state: "unknown" };
      rowService.push(s.short);
      rowStatus.push(shortState(r.state));
      rowRegion.push(regionText(r, exitInfo));
    }
    var cols = group.length + 1;
    var widths = [];
    for (var c = 0; c < cols; c++) {
      var w = displayWidth(rowService[c]);
      w = Math.max(w, displayWidth(rowStatus[c]));
      w = Math.max(w, displayWidth(rowRegion[c]));
      widths.push(w);
    }
    textLines.push(buildTextRow(rowService, widths));
    textLines.push(buildTextRow(rowStatus, widths));
    textLines.push(buildTextRow(rowRegion, widths));
    if (g === 0) textLines.push("");
  }

  // ---- HTML 表格 ----
  var html = '<div style="font-family: Menlo, Consolas, monospace; font-size: 14px; line-height: 1.9; color: #333;">';
  if (exitInfo) {
    html += '<div>🖥 出口IP:' + exitInfo.ip + ' ' + flagEmoji(exitInfo.countryCode) + ' ' + exitInfo.country + '</div>';
  }
  if (NODE) html += '<div>🚀 节点:' + NODE + '</div>';
  html += htmlTable(groups[0], results, exitInfo);
  html += '<div style="height:10px;"></div>';
  html += htmlTable(groups[1], results, exitInfo);
  html += '</div>';

  $done({
    title: "🎬 流媒体解锁",
    content: textLines.join("\n"),
    htmlMessage: html,
    icon: "play.tv",
    "icon-color": anyChecked ? "#007AFF" : "#FF3B30"
  });
}

// ---- 各服务判定 ----
function blockedStatus(res) {
  var st = res && res.status;
  return st === 403 || st === 429 || st === 503;
}

var SERVICES = [
  {
    key: "netflix",
    label: "🎬 Netflix",
    short: "Netflix",
    url: "https://www.netflix.com/title/80018499",
    check: function (err, res, body) {
      if (err || !body) return { state: "unknown" };
      if (blockedStatus(res)) return { state: "unknown" };
      // 影片页正常渲染时含片名 Test Patterns(80018499 为 Netflix 测试片,各区均有);
      // 被风控拦截或无版权时片名不出现,标题变 Unavailable 或出现代理报错
      if (/Test Patterns/.test(body)) return { state: "ok" };
      if (/<title>\s*Unavailable\s*<\/title>/i.test(body)) return { state: "no" };
      if (/is not available in your country/i.test(body)) return { state: "no" };
      if (/unblocker or proxy/i.test(body)) return { state: "no" };
      return { state: "unknown" };
    }
  },
  {
    key: "disney",
    label: "✨ Disney+",
    short: "Disney+",
    url: "https://www.disneyplus.com/",
    check: function (err, res, body) {
      if (err || !body) return { state: "unknown" };
      if (blockedStatus(res)) return { state: "unknown" };
      if (/not available in your region/i.test(body)) return { state: "no" };
      // 可用地区首页带 GET DISNEY+ 订阅入口;locale 形如 "en-us",后半段即地区
      if (/get disney\+/i.test(body)) {
        var m = body.match(/"locale"\s*:\s*"[a-z]{2}-([a-zA-Z]{2})"/);
        return { state: "ok", region: m ? m[1].toUpperCase() : null };
      }
      return { state: "unknown" };
    }
  },
  {
    key: "youtube",
    label: "▶️ YouTube Premium",
    short: "YouTube",
    url: "https://www.youtube.com/premium",
    check: function (err, res, body) {
      if (err || !body) return { state: "unknown" };
      if (blockedStatus(res)) return { state: "unknown" };
      if (/not available in your country/i.test(body)) return { state: "no" };
      if (/YouTube Premium/i.test(body)) {
        // 页面内嵌配置含 "gl":"US",即 YouTube 识别到的地区
        var m = body.match(/"gl"\s*:\s*"([A-Z]{2})"/);
        return { state: "ok", region: m ? m[1] : null };
      }
      return { state: "unknown" };
    }
  },
  {
    key: "chatgpt",
    label: "🤖 ChatGPT",
    short: "ChatGPT",
    url: "https://api.openai.com/v1/models",
    check: function (err, res, body) {
      var st = res && res.status;
      // 不带 key 请求模型列表:401 = 可达(已解锁);403 + unsupported_country = 地区封锁
      if (st === 401) return { state: "ok" };
      if (st === 403) {
        if (body && /unsupported_country|not available in your country/i.test(body)) return { state: "no" };
        return { state: "unknown" };
      }
      return { state: "unknown" };
    }
  },
  {
    key: "tiktok",
    label: "🎵 TikTok",
    short: "TikTok",
    url: "https://www.tiktok.com/",
    check: function (err, res, body) {
      if (err || !body) return { state: "unknown" };
      if (blockedStatus(res)) return { state: "unknown" };
      // 首页内嵌 service-region 脚本含 vregion:"US-TTP";退而求其次取 "region":"US"
      var m = body.match(/"vregion"\s*:\s*"([A-Z]{2})-/);
      if (!m) m = body.match(/"region"\s*:\s*"([A-Z]{2})"/);
      if (m) return { state: "ok", region: m[1] };
      return { state: "unknown" };
    }
  },
  {
    key: "max",
    label: "🎞️ Max",
    short: "Max",
    url: "https://www.max.com/",
    check: function (err, res, body) {
      if (err || !body) return { state: "unknown" };
      if (blockedStatus(res)) return { state: "unknown" };
      if (/not available in your region/i.test(body)) return { state: "no" };
      if (/max|hbo/i.test(body)) return { state: "ok" };
      return { state: "unknown" };
    }
  },
  {
    key: "hulu",
    label: "📺 Hulu",
    short: "Hulu",
    url: "https://www.hulu.com/",
    check: function (err, res, body) {
      if (err || !body) return { state: "unknown" };
      if (blockedStatus(res)) return { state: "unknown" };
      if (/not available in your region/i.test(body)) return { state: "no" };
      if (/only available in the u\.s/i.test(body)) return { state: "no" };
      if (/hulu/i.test(body)) return { state: "ok" };
      return { state: "unknown" };
    }
  },
  {
    key: "primevideo",
    label: "📦 Prime Video",
    short: "Prime",
    url: "https://www.primevideo.com/",
    check: function (err, res, body) {
      if (err || !body) return { state: "unknown" };
      if (blockedStatus(res)) return { state: "unknown" };
      if (/not available in your region/i.test(body)) return { state: "no" };
      if (/primevideo|prime video/i.test(body)) return { state: "ok" };
      return { state: "unknown" };
    }
  }
];

// ---- 并行检测 ----
var results = {};
var exitInfo = null;
var pending = SERVICES.length + 1; // 8 个服务 + 1 个出口 IP

function step() {
  if (--pending > 0) return;
  var anyChecked = false;
  for (var i = 0; i < SERVICES.length; i++) {
    var r = results[SERVICES[i].key] || { state: "unknown" };
    if (r.state !== "unknown") anyChecked = true;
  }
  finish(results, exitInfo, anyChecked);
}

function getOpt(url, timeout) {
  var p = { url: url, timeout: timeout };
  if (NODE) p.node = NODE;
  return p;
}

for (var i = 0; i < SERVICES.length; i++) {
  (function (s) {
    $httpClient.get(getOpt(s.url, 5000), function (err, res, body) {
      try {
        results[s.key] = s.check(err, res, body || "");
      } catch (e) {
        results[s.key] = { state: "unknown" };
      }
      step();
    });
  })(SERVICES[i]);
}

// 出口 IP 与归属地(与 IP-Info.js 同源 api.ip.sb),只做展示用,失败不影响检测结果
$httpClient.get(getOpt("https://api.ip.sb/geoip", 4000), function (err, res, body) {
  try {
    if (!err && body) {
      var d = JSON.parse(body);
      if (d.ip) {
        exitInfo = { ip: d.ip, country: d.country || "", countryCode: d.country_code || "" };
      }
    }
  } catch (e) {}
  step();
});
