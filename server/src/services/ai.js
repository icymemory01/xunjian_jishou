'use strict';

const config = require('../config');

const PLATFORM_SYSTEM = `你是“寻建”平台的 AI 助手“寻建小寻”。寻建是面向建筑建材供需双方的智能撮合与信用展示平台，只做信息撮合与信用展示，不设支付、资金池、履约担保或供应链金融，也不替双方作出交易或质量承诺。
账号身份：访客、个人、企业负责人（企业通过平台审核后）、平台管理员（个人账号上的审核权限）、总管理（可审批/撤销管理员）。
主要功能：发布项目需求、拆解材料清单与进度、上传标书并辅助解析、供应商入驻与已核验货源、货源大厅、智能匹配、提交报价、锁定供货意向（仅意向，非合同/订单）、信用中心（资质、履约、商会荣誉、违规通报、举报与更新线索、黑名单）、商会公开公告归档、首页精选轮播、移动端适配。
规则：回答使用简洁、务实的中文；不确定的信息不要编造，特别是企业信用、价格、项目进度；AI 只提供提示，审核与核验必须由人工确认；引导用户到对应页面操作。不要声称平台提供付款、担保或交易托管。`;

const MATERIAL_HINTS = [
  '螺纹钢', '热轧卷板', '冷轧卷板', '钢结构', 'H型钢', '工字钢', '水泥', '防水卷材', '防水涂料',
  '铝型材', '商品混凝土', '混凝土', '砂石', '碎石', '中砂', '砌块', '加气混凝土砌块', '电缆', '电线',
  '钢管', '镀锌钢管', '模板', '木方', '瓷砖', '涂料', '沥青混凝土', '沥青', '玻璃', '门窗', '幕墙',
  '钢筋', '钢板', '镀锌板', '石膏板', '龙骨', '保温板', '砂浆', '管材', 'PVC管', '阀门', '桥架'
];

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function callChat(messages, opts = {}) {
  const { temperature = 0.3, maxTokens = 800, timeoutMs = 35000 } = opts;
  if (!config.ai.configured) throw new Error('AI 未配置');
  const res = await fetch(`${config.ai.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${config.ai.apiKey}`
    },
    body: JSON.stringify({
      model: config.ai.model,
      messages,
      temperature,
      max_tokens: maxTokens,
      stream: false
    }),
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.text()).slice(0, 300); } catch (_) { /* ignore */ }
    throw new Error(`AI 接口返回 ${res.status}: ${detail}`);
  }
  const data = await res.json();
  const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!content || typeof content !== 'string') throw new Error('AI 返回内容为空');
  return content.trim();
}

function localChat(message) {
  const q = String(message || '');
  const notes = [];
  if (/支付|资金池|担保|金融|垫资|付款|托管|交易|合同|下单/.test(q)) {
    notes.push('寻建只做信息撮合与信用展示，不设支付、资金池、履约担保或供应链金融。平台上的“锁定供货意向”只是记录对接意向，不等于成交承诺或订单；交易与履约由双方线下自主完成并自行核实。');
  }
  if (/发布|项目需求|标书|拆解|材料清单/.test(q)) {
    notes.push('发布项目：登录后进入“项目大厅 → 发布项目需求”，填写项目地区、阶段、风险等级、预算与材料清单，可上传标书（PDF / Word(.docx) / TXT）并用 AI 辅助识别品类、数量与预算，提交后由平台管理员人工核验，通过后上线。材料进度条会区分已锁定与缺口。');
  }
  if (/货源|挂单|供应商入驻|急售|经济型|质量等级/.test(q)) {
    notes.push('供应商入驻与货源：企业通过审核后，企业负责人在“企业中心”添加供应商信息并提交平台核验；再为已核验供应商新增货源。货源需通过人工核验才进入货源大厅与智能匹配。急售货源必须填写原因、批次、仓库、生产日期、使用限制与检测说明；高安全项目会自动屏蔽急售与经济型货源。');
  }
  if (/报价|锁定|意向|招标|价格/.test(q)) {
    notes.push('报价与锁定：企业负责人可以在已上线项目的材料下，用本企业已核验、已上线的货源提交报价；同一供应商对同一材料只保留一条有效报价。项目方（或所属企业负责人）查看报价后，可“锁定供货意向”并记录数量；锁定是意向记录，不是支付或合同。高安全项目不能使用急售或经济型货源报价。');
  }
  if (/信用|荣誉|违规|通报|黑名单|举报|线索|公告|资质|履约/.test(q)) {
    notes.push('信用中心：平台归集企业资质、履约记录、商会荣誉、违规通报、举报与更新线索及黑名单，并归档商会公开公告。登录后进入“信用中心”查看企业档案；在企业档案页可提交举报或更新线索，由管理员人工核验后入档。信用分只是平台归集信息的展示参考，不替代司法信用或平台担保。');
  }
  if (/企业|创建企业|邀请|加入|退出|负责人|转交|成员/.test(q)) {
    notes.push('企业成员：个人可在“个人中心”创建企业（成为第一负责人，等待平台审核）或填写企业名称与统一社会信用代码申请加入；也能接受或拒绝企业邀请。企业通过审核后，任一已生效的企业负责人可邀请成员、审批加入或退出申请。第一负责人退出前必须先转交第一负责人；管理员账号不能创建或加入企业。');
  }
  if (/管理员|总管理|权限|审核|工作台/.test(q)) {
    notes.push('管理员与总管理：个人账号可在注册或个人中心申请成为平台管理员，由总管理在“工作台”审批或撤销。总管理由服务器配置的手机号/邮箱识别。管理员使用个人账号登录，可在工作台人工核验企业、项目、供应商、货源、线索，并导入商会公告；管理员不能加入企业。');
  }
  if (/登录|注册|验证码|密码|账号/.test(q)) {
    notes.push('账号：个人注册需要手机号、邮箱和密码，并会验证手机号验证码；当前演示环境的验证码会直接显示在页面上，正式上线前应切换为真实短信通道。忘记密码时可用绑定手机号验证码重置。');
  }
  if (!notes.length) {
    return '我是寻建小寻，可以帮你了解：\n• 项目发布与标书识别\n• 企业入驻、货源挂单与核验\n• 报价与锁定供货意向\n• 企业成员与管理员权限\n• 信用档案、举报线索与商会公告\n你可以补充具体问题，或直接告诉我你想完成的操作。';
  }
  return `${notes.join('\n\n')}\n\n提示：以上为平台规则说明，涉及企业信用、项目进度和审核结果的内容以平台人工核验为准。`;
}

async function chat({ message, history, contextText }) {
  if (!config.ai.configured) {
    return { reply: localChat(message), source: 'local' };
  }
  const messages = [{ role: 'system', content: PLATFORM_SYSTEM }];
  if (contextText) messages.push({ role: 'system', content: `当前登录上下文（仅用于回答，不代表任何业务承诺）：\n${contextText}` });
  for (const item of history) messages.push({ role: item.role, content: item.content });
  messages.push({ role: 'user', content: message });
  try {
    const reply = await callChat(messages, { maxTokens: 900, timeoutMs: 40000 });
    return { reply, source: 'ai' };
  } catch (err) {
    console.warn('[xunjian] AI chat failed, falling back to rules:', err.message);
    return { reply: `AI 服务暂时不可用，先给出平台规则提示：\n\n${localChat(message)}`, source: 'local', degraded: true };
  }
}

function localPolish(text) {
  let out = String(text || '').replace(/\s+/g, ' ').trim();
  if (!out) return '';
  out = out.replace(/\s*([，。；：、])/g, '$1');
  if (!/[。！？.!?]$/.test(out)) out += '。';
  return out;
}

async function polish(text) {
  if (!config.ai.configured) return { text: localPolish(text), source: 'local' };
  const messages = [
    {
      role: 'system',
      content: '你是建筑建材货源描述润色助手。只优化表达，使其清晰、客观、适合 B2B 展示；禁止虚构认证、检测结论、库存、价格或交付承诺；不得修改任何数字、单位、日期与规格；不要添加原意没有的内容。只输出润色后的正文，不要解释。'
    },
    { role: 'user', content: String(text) }
  ];
  try {
    const out = await callChat(messages, { temperature: 0.2, maxTokens: 500, timeoutMs: 30000 });
    const cleaned = out.replace(/^["'“”《》]+|["'“”《》]+$/g, '').trim();
    if (!cleaned) return { text: localPolish(text), source: 'local' };
    return { text: cleaned.slice(0, 2000), source: 'ai' };
  } catch (err) {
    console.warn('[xunjian] AI polish failed:', err.message);
    return { text: localPolish(text), source: 'local', degraded: true };
  }
}

function extractJsonObject(text) {
  const raw = String(text || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('没有找到 JSON');
  return JSON.parse(raw.slice(start, end + 1));
}

function normalizeParsed(obj, source) {
  const data = obj && typeof obj === 'object' ? obj : {};
  const materials = [];
  if (Array.isArray(data.materials)) {
    for (const item of data.materials.slice(0, 40)) {
      if (!item || typeof item !== 'object') continue;
      const name = String(item.name || '').trim().slice(0, 60);
      if (!name) continue;
      const qty = Number(item.quantity);
      const target = item.target_price === null || item.target_price === undefined || item.target_price === '' ? null : Number(item.target_price);
      materials.push({
        name,
        spec: String(item.spec || '').trim().slice(0, 80),
        quantity: Number.isFinite(qty) && qty > 0 ? qty : 0,
        unit: String(item.unit || '吨').trim().slice(0, 10) || '吨',
        target_price: Number.isFinite(target) && target > 0 ? target : null
      });
    }
  }
  return {
    title: String(data.title || '').trim().slice(0, 120),
    budget: String(data.budget || '').trim().slice(0, 80),
    duration: String(data.duration || '').trim().slice(0, 80),
    summary: String(data.summary || '').trim().slice(0, 400),
    materials,
    source
  };
}

function heuristicParseBid(text) {
  const raw = String(text || '').replace(/\r/g, '');
  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  let title = '';
  for (const line of lines.slice(0, 12)) {
    if (line.length >= 4 && line.length <= 80 && /项目|工程|招标|标书|采购|建设/.test(line)) { title = line; break; }
  }
  if (!title) title = (lines.find((l) => l.length >= 4) || '').slice(0, 80);

  let budget = '';
  const budgetMatch = raw.match(/(?:预算|总投资|总造价|控制价|最高限价|金额)[^\d]{0,12}([\d,]+(?:\.\d+)?)\s*(亿元|万元|元)/);
  if (budgetMatch) budget = `${budgetMatch[1]} ${budgetMatch[2]}`;

  let duration = '';
  const durMatch = raw.match(/(?:工期|建设周期|计划工期)[^\d]{0,8}(\d+(?:\.\d+)?)\s*(日历天|天|个月|月|年)/);
  if (durMatch) duration = `${durMatch[1]} ${durMatch[2]}`;

  const materials = [];
  const seen = new Set();
  const unitPattern = '吨|t|T|卷|米|m|平方米|㎡|m²|m3|m³|立方米|套|件|根|张|个|块|只|樘|台';
  const qtyRe = new RegExp(`([\\d,]+(?:\\.\\d+)?)\\s*(${unitPattern})`);

  for (const keyword of MATERIAL_HINTS) {
    let from = 0;
    let hits = 0;
    while (hits < 2) {
      const idx = raw.indexOf(keyword, from);
      if (idx < 0) break;
      from = idx + keyword.length;
      const windowText = raw.slice(idx, idx + 100);
      const qtyMatch = windowText.match(qtyRe);
      if (!qtyMatch) continue;
      const quantity = Number(qtyMatch[1].replace(/,/g, ''));
      if (!Number.isFinite(quantity) || quantity <= 0) continue;
      const specMatch = windowText.match(/(HRB\d+E?|Q\d+[A-Z]?|C\d{2}|P\.?O\s?42\.5|SBS|APP|6063|Φ\s?[\d.]+(?:\s?[-~]\s?[\d.]+)?|(?:厚度?\s?)?[\d.]+\s?mm)/i);
      const spec = specMatch ? specMatch[0].trim() : '';
      const key = `${keyword}|${spec}`;
      if (seen.has(key)) { hits += 1; continue; }
      seen.add(key);
      materials.push({ name: keyword, spec, quantity, unit: qtyMatch[2] === 'T' ? '吨' : qtyMatch[2] === 'm' ? '米' : qtyMatch[2], target_price: null });
      hits += 1;
    }
  }

  if (!materials.length) {
    const lineRe = /^(.{2,80}?)[\s：:，,]*([\d,]+(?:\.\d+)?)\s*(吨|卷|米|平方米|㎡|m³|立方米|套|件|根|张|个|块|只|樘|台)/;
    for (const line of lines) {
      const m = line.match(lineRe);
      if (!m) continue;
      const name = m[1].replace(/^.*[：:]\s*/, '').trim().slice(0, 60);
      if (!name || /预算|金额|工期|日期|电话|邮编/.test(name)) continue;
      const quantity = Number(m[2].replace(/,/g, ''));
      if (!Number.isFinite(quantity) || quantity <= 0) continue;
      const key = `${name}|`;
      if (seen.has(key)) continue;
      seen.add(key);
      materials.push({ name, spec: '', quantity, unit: m[3], target_price: null });
      if (materials.length >= 20) break;
    }
  }

  return {
    title,
    budget,
    duration,
    summary: raw.replace(/\s+/g, ' ').slice(0, 220),
    materials,
    source: 'heuristic'
  };
}

async function parseBidText(text) {
  const content = String(text || '').trim();
  let parsed = null;
  if (config.ai.configured && content) {
    const schema = '严格只输出一个 JSON 对象，不要 Markdown 代码块，不要解释。结构：{"title":"项目名称","budget":"预算，例如 约2400万元，没有则留空","duration":"工期，例如 180 日历天，没有则留空","summary":"80字以内摘要","materials":[{"name":"材料名称","spec":"规格型号，没有则留空","quantity":数字或null,"unit":"吨/卷/米/㎡/m³/套等","target_price":数字或null}]}。只提取文本中明确出现的信息，不要猜测数量；无法确定的数量用 null。';
    try {
      const out = await callChat([
        { role: 'system', content: `你是建筑工程标书信息抽取助手。${schema}` },
        { role: 'user', content: content.slice(0, 30000) }
      ], { temperature: 0.1, maxTokens: 1800, timeoutMs: 45000 });
      parsed = normalizeParsed(extractJsonObject(out), 'ai');
      if (parsed.error) parsed = null;
    } catch (err) {
      console.warn('[xunjian] AI bid parse failed:', err.message);
      parsed = null;
    }
  }
  if (!parsed) {
    parsed = heuristicParseBid(content);
    if (config.ai.configured) parsed.degraded = true;
  }
  return parsed;
}

module.exports = { chat, localChat, polish, localPolish, parseBidText, heuristicParseBid, PLATFORM_SYSTEM };
