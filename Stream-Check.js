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
 * 显示格式:竖排卡片列表,一行一个服务(图标+名字在左,状态+地区在右),
 * 顶部一行汇总(✅ X 已解锁 · ❌ Y 未解锁 · ⚠️ Z 失败)。已解锁的服务都
 * 显示地区:以出口 IP 归属地为准,服务方页面解析的地区只在拿不到出口
 * 归属地时备用。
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

// ---- 卡片列表(点进面板后显示,字体颜色生效) ----
// 用无边框表格做两列对齐(服务 | 状态+地区),Loon 的 htmlMessage 只保证
// 字体类样式生效,表格结构本身可正常渲染,视觉上就是一行一个服务的列表。
function htmlList(results, exitInfo) {
  var html = '<table style="font-family: Menlo, Consolas, monospace; font-size: 15px; line-height: 2.0; border-collapse: collapse;">';
  for (var i = 0; i < SERVICES.length; i++) {
    var s = SERVICES[i];
    var r = results[s.key] || { state: "unknown" };
    var color = r.state === "ok" ? "#2B8A3E" : r.state === "no" ? "#E03131" : "#F08C00";
    var region = regionText(r, exitInfo);
    html += '<tr><td style="padding: 0 12px 0 0;">' + s.label + '</td>';
    html += '<td style="color:' + color + '; font-weight:600;">' + shortState(r.state) + '</td>';
    html += '<td style="padding: 0 0 0 8px; color:#0B7285;">' + region + '</td></tr>';
  }
  html += '</table>';
  return html;
}

function finish(results, exitInfo, anyChecked) {
  // 统计
  var okCount = 0, noCount = 0, unkCount = 0;
  for (var i = 0; i < SERVICES.length; i++) {
    var r = results[SERVICES[i].key] || { state: "unknown" };
    if (r.state === "ok") okCount++;
    else if (r.state === "no") noCount++;
    else unkCount++;
  }
  var summary = "✅ " + okCount + " 已解锁 · ❌ " + noCount + " 未解锁 · ⚠️ " + unkCount + " 失败";

  // 服务标签最大显示宽度(纯文本等宽对齐用)
  var maxLabelWidth = 0;
  for (var i = 0; i < SERVICES.length; i++) {
    maxLabelWidth = Math.max(maxLabelWidth, displayWidth(SERVICES[i].label));
  }

  // ---- 纯文本列表(等宽对齐) ----
  var textLines = [];
  if (exitInfo) {
    textLines.push("🖥 出口IP:" + exitInfo.ip + " " + flagEmoji(exitInfo.countryCode) + " " + exitInfo.country);
  }
  if (NODE) textLines.push("🚀 节点:" + NODE);
  textLines.push(summary);
  for (var i = 0; i < SERVICES.length; i++) {
    var s = SERVICES[i];
    var r = results[s.key] || { state: "unknown" };
    var region = regionText(r, exitInfo);
    var line = padTo(s.label, maxLabelWidth) + "  " + shortState(r.state);
    if (region) line += " " + region;
    textLines.push(line);
  }

  // ---- HTML 卡片列表 ----
  var html = '<div style="font-family: Menlo, Consolas, monospace; font-size: 15px; line-height: 2.0; color: #333;">';
  if (exitInfo) {
    html += '<div>🖥 出口IP:' + exitInfo.ip + ' ' + flagEmoji(exitInfo.countryCode) + ' ' + exitInfo.country + '</div>';
  }
  if (NODE) html += '<div>🚀 节点:' + NODE + '</div>';
  html += '<div><span style="color:#2B8A3E;font-weight:600;">✅ ' + okCount + ' 已解锁</span> · <span style="color:#E03131;font-weight:600;">❌ ' + noCount + ' 未解锁</span> · <span style="color:#F08C00;font-weight:600;">⚠️ ' + unkCount + ' 失败</span></div>';
  html += htmlList(results, exitInfo);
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
