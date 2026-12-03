/**
 * 流媒体地区解锁查询面板 — Loon Generic Script(面板脚本)
 *
 * 由 Muse 开发,配合「出口IP信息」插件(IP-Info.plugin)使用。
 *
 * 检测当前出口(或长按指定节点)对主流流媒体的解锁情况:
 * Netflix / Disney+ / YouTube Premium / ChatGPT / TikTok / Max / Hulu / Prime Video
 *
 * 判定说明:
 * - ✅ 已解锁:服务可正常访问。Netflix 以指定影片页能否打开判定;
 *   ChatGPT 以 api.openai.com/v1/models 返回 401(可达)判定;
 *   TikTok / YouTube Premium / Disney+ 会一并显示服务方识别到的地区。
 * - ❌ 未解锁:服务明确提示该地区不可用。
 * - ⚠️ 检测失败:请求超时、被风控拦截或页面结构变化,无法判定——不等于未解锁。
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

// ---- 状态文本与配色 ----
function stateText(state, region) {
  var r = region ? " " + flagEmoji(region) + " " + region : "";
  if (state === "ok") return "✅ 已解锁" + r;
  if (state === "no") return "❌ 未解锁" + r;
  return "⚠️ 检测失败";
}

function colorLine(line) {
  var idx = line.indexOf(":");
  if (idx < 0) return line;
  var tail = line.slice(idx + 1);
  var color = "#333333";
  if (tail.indexOf("✅") === 0) color = "#2B8A3E";
  else if (tail.indexOf("❌") === 0) color = "#E03131";
  else if (tail.indexOf("⚠️") === 0) color = "#F08C00";
  else if (line.indexOf("🖥 出口") === 0) color = "#D6336C";
  else if (line.indexOf("🚀 节点") === 0) color = "#0B7285";
  return line.slice(0, idx + 1) + '<span style="color:' + color + ';">' + tail + "</span>";
}

function finish(lines, anyChecked) {
  // 内容区样式与 IP-Info.js 同款。真机实测结论:Loon 的 htmlMessage 只渲染字体类样式
  // (字体/字号/粗细/颜色/阴影),背景、圆角、阴影框、居中一律不生效——下列样式中实际生效
  // 的是字体部分,其余为无害冗余,保留以待 Loon 渲染器改进。
  var style =
    "background: linear-gradient(135deg, #ff9a9e, #fadfd8);" +
    "border-radius: 15px;" +
    "padding: 20px 14px;" +
    "box-shadow: 0 4px 14px rgba(255, 154, 158, 0.45);" +
    "text-align: center;" +
    "font-family: 'Chalkboard SE', 'Comic Sans MS', 'Marker Felt', 'Apple Color Emoji', -apple-system, sans-serif;" +
    "color: #333;" +
    "font-size: 16px;" +
    "font-weight: 600;" +
    "line-height: 1.8;" +
    "margin: 0;" +
    "text-shadow: 1px 1px 2px #fff;";
  var html = '<p style="' + style + '">' + lines.map(colorLine).join("</br>") + "</p>";
  $done({
    title: "🎬 流媒体解锁",
    content: lines.join("\n"),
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
  var lines = [];
  if (exitInfo) {
    lines.push("🖥 出口IP:" + exitInfo.ip + " " + flagEmoji(exitInfo.countryCode) + " " + exitInfo.country);
  }
  if (NODE) lines.push("🚀 节点:" + NODE);
  var anyChecked = false;
  for (var i = 0; i < SERVICES.length; i++) {
    var s = SERVICES[i];
    var r = results[s.key] || { state: "unknown" };
    if (r.state !== "unknown") anyChecked = true;
    lines.push(s.label + ":" + stateText(r.state, r.region));
  }
  finish(lines, anyChecked);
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
