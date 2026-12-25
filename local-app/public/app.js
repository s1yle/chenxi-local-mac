const $ = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const desktopBridge = window.chenxiDesktop?.isDesktop === true ? window.chenxiDesktop : null;
const desktopInfo = { serviceOrigin: location.origin, dataDirectoryLabel: '%APPDATA%\\chenxi-local\\data' };
const state = { tab: 'search', settings: {}, stats: {}, questions: [], total: 0, page: 1, query: '', result: null, draft: { title: '', options: '', type: 'single' }, busy: false, settingsBusy: false, settingsSave: null, bankFeedback: null, modelIds: [], modelListBaseUrl: '', ocsConfig: '', history: [] };
let toastTimer;
let serviceReady = false;
function toast(message) { const node = $('#toast'); node.textContent = message; node.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { node.hidden = true; }, 5000); }
async function initDesktop() {
  if (!desktopBridge) return;
  document.body.classList.add('desktop-mode');
  if (desktopBridge.platform === 'darwin') document.body.classList.add('desktop-macos');
  $('#desktop-titlebar').hidden = false;
  if (typeof desktopBridge.getState !== 'function') return;
  try {
    const info = await desktopBridge.getState();
    if (typeof info?.version === 'string' && /^\d+\.\d+\.\d+$/.test(info.version)) document.querySelectorAll('.version').forEach(node => { node.textContent = `v${info.version}`; });
    if (typeof info?.dataDirectoryLabel === 'string' && info.dataDirectoryLabel.length <= 300) desktopInfo.dataDirectoryLabel = info.dataDirectoryLabel;
    // The visible service address belongs to this page, including an isolated QA port.
    if (typeof info?.serviceOrigin === 'string' && info.serviceOrigin === location.origin) desktopInfo.serviceOrigin = info.serviceOrigin;
  } catch { toast('桌面信息暂不可用，题库仍可正常使用。'); }
}
async function desktopAction(action, button) {
  const method = action === 'open-data-folder' ? 'openDataFolder' : action === 'hide-to-tray' ? 'hideToTray' : '';
  if (!desktopBridge || !method || typeof desktopBridge[method] !== 'function') throw new Error('请在桌面版中使用此功能。');
  button.disabled = true;
  try { const result = await desktopBridge[method](); if (result?.ok === false) throw new Error(result.message || '桌面操作未完成，请重试。'); }
  finally { button.disabled = false; }
}
async function api(path, body, method) {
  let response;
  try { response = await fetch(path, { method: method || (body ? 'POST' : 'GET'), signal: AbortSignal.timeout(['/api/search', '/api/models', '/api/test-connection'].includes(path) ? 90000 : 15000), headers: { 'x-local-client': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); }
  catch { throw Object.assign(new Error('未收到本地服务的回应，请确认题库程序仍在运行后重试；保存结果可重新打开页面核对。'), { uncertain: true }); }
  let data;
  try { data = await response.json(); } catch { throw Object.assign(new Error('本地服务未返回有效确认，请刷新页面核对保存结果。'), { uncertain: response.ok }); }
  if (!response.ok || data.ok === false) throw new Error(data.error?.message || '操作未完成，请重试');
  return data;
}
const title = (eyebrow, heading, description) => `<div class="page-heading"><span class="eyebrow">${escape(eyebrow)}</span><h1>${escape(heading)}</h1><p>${escape(description)}</p></div>`;
const queryTime = value => {
  const parsed = new Date(value);
  return Number.isNaN(+parsed) ? '时间未知' : new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(parsed);
};
const setupGuide = () => !state.settings.keyConfigured && !state.stats.questions ? '<div class="setup-guide" aria-label="首次使用指引"><button type="button" data-tab="settings"><span>1</span>配置 AI 模型</button><span aria-hidden="true">→</span><button type="button" data-tab="settings"><span>2</span>测试连接</button><span aria-hidden="true">→</span><button type="button" data-tab="ocs"><span>3</span>接入 OCS</button></div>' : '';
function answerMarkup(item) {
  return `<article class="answer-card"><div class="answer-head"><span class="tag">${item.source === 'cache' ? '本地命中' : 'AI 参考'}</span><span>${escape(item.sourceLabel || '本地题库')}</span><button class="text-button" data-action="copy-answer">复制答案</button></div><h2>参考答案</h2><div class="answer-text">${escape(item.answer)}</div>${item.analysis ? `<div class="analysis"><strong>解析</strong><p>${escape(item.analysis)}</p></div>` : ''}<p class="hint">已保存在本地题库。可在题库中修订答案，后续相同题目优先使用修订结果。</p></article>`;
}
function renderSearch() {
  $('#view').innerHTML = `${title('YOUR LOCAL STUDY SPACE', '把问题留给题库，把时间留给理解。', '先查本地题库，未命中再调用你自己的 AI。')}<div class="metrics"><span><strong>${state.stats.questions || 0}</strong> 本地题目</span><span><strong>${state.stats.queries || 0}</strong> 近期查询</span><span class="key-status">${state.settings.keyConfigured ? '✓ AI Key 已配置' : '○ 等待配置 AI Key'}</span></div>${setupGuide()}${!state.settings.keyConfigured ? '<div class="notice">先在 <button class="text-button" data-tab="settings">AI 设置</button> 填写自己的 Key，或导入已有题库后直接检索。</div>' : ''}<form id="search-form" class="card search-card"><label for="question">题目</label><textarea id="question" name="title" rows="4" maxlength="5000" required placeholder="输入或粘贴题干，支持单选、多选、判断、填空与简答…">${escape(state.draft.title)}</textarea><div class="form-grid"><label>题型<select name="type">${[['single', '单选题'], ['multiple', '多选题'], ['judgement', '判断题'], ['completion', '填空题'], ['', '简答题']].map(([v, l]) => `<option value="${v}" ${v === state.draft.type ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label>选项（每行一个，可选）<textarea name="options" rows="3" maxlength="12000" placeholder="A. 选项一&#10;B. 选项二">${escape(state.draft.options)}</textarea></label></div><div class="form-bottom"><span class="hint">当前支持文字题 · Ctrl / ⌘ + Enter 搜题</span><button class="primary" type="submit" ${state.busy ? 'disabled' : ''}>${state.busy ? '正在查找答案…' : '开始搜题 →'}</button></div></form>${state.result ? answerMarkup(state.result) : '<div class="empty"><span>✧</span><strong>每一次理解，都值得保存</strong><p>搜题后，参考答案和解析会显示在这里。</p></div>'}${state.history.length ? `<section class="recent"><h2>最近查询</h2>${state.history.slice(0, 5).map(item => `<div class="recent-item"><span>${escape(item.question)}</span><small>${item.source === 'cache' ? '本地命中' : 'AI 回答'}</small></div>`).join('')}</section>` : ''}`;
}
function renderSettings() {
  const models = state.modelListBaseUrl === state.settings.baseUrl ? state.modelIds : [];
  $('#view').innerHTML = `${title('AI CONNECTION', '连接你自己的 AI', '支持 DeepSeek 官方、其他模型平台与 OpenAI 兼容中转站。')}<form id="settings-form" class="card settings-form"><label for="provider">快捷填写<select id="provider" aria-describedby="provider-help"><option value="custom">自定义 OpenAI 兼容接口</option><option value="deepseek">DeepSeek 官方</option><option value="siliconflow">硅基流动</option><option value="dashscope">阿里百炼</option><option value="relay">中转站 / 第三方兼容接口</option><option value="ollama">Ollama 本机兼容接口</option></select></label><p class="provider-help" id="provider-help">选择平台可快捷填写地址和模型；也可以直接手填你的服务商配置。</p><label for="settings-base-url">API 地址<input id="settings-base-url" name="baseUrl" type="url" value="${escape(state.settings.baseUrl)}" required maxlength="2000" placeholder="https://api.example.com/v1" aria-describedby="base-url-help"></label><p class="field-help" id="base-url-help">可填写接口根地址、带 /v1 的地址，或完整的 /chat/completions 地址。请填写 API 地址，勿填聊天网页地址。</p><label for="settings-model">模型名称<input id="settings-model" name="model" value="${escape(state.settings.model)}" required maxlength="200" placeholder="手填模型 ID，或从读取到的列表选择" list="model-options" autocomplete="off" aria-describedby="model-help"><datalist id="model-options">${models.map(model => `<option value="${escape(model)}"></option>`).join('')}</datalist></label><p class="field-help" id="model-help">模型 ID 以当前服务商为准。读取列表后可选择，也可以继续手填；不会自动替换你已填写的模型。</p><label for="settings-api-key">API Key <span class="hint" id="saved-key-status">${state.settings.keyConfigured ? '已保存；留空保持原 Key' : '尚未配置'}</span><input id="settings-api-key" name="apiKey" type="password" autocomplete="off" maxlength="4096" placeholder="仅填写新 Key，保存后不再显示"></label><p class="hint settings-platform-note">接口地址、模型与 Key 应来自同一平台。Key 仅保存在这台电脑，题目直接发送给你配置的服务商。</p><div class="connection-tools"><div class="connection-tool-buttons"><button type="button" class="secondary" data-action="read-models">读取模型列表</button><button type="button" class="secondary" data-action="test-connection">测试连接</button></div><p class="field-help">两项操作会先保存当前设置。测试连接会发送一次少量 Token 的真实请求，可能产生模型平台费用。</p><div id="connection-status" class="connection-feedback" role="status" aria-live="polite" hidden></div></div><div data-save-feedback class="save-feedback" role="status" aria-live="polite" hidden></div><div class="form-bottom"><button type="button" class="text-button danger" data-action="clear-key" ${state.settings.keyConfigured ? '' : 'disabled'}>移除已保存的 Key</button><button class="primary" type="submit">保存设置</button></div></form><div class="note-card"><h2>本地数据由你保管</h2><p>桌面版的 Key 和题库保存在系统应用数据目录；源码版默认保存在 data 目录。完整备份时，数据库与 master.key 需要一起保留。题库不会自动上传到晨曦在线服务。中转站需要兼容 OpenAI Chat Completions 协议，具体可用模型由中转站决定。</p>${desktopBridge ? `<div class="data-directory-tools"><code>${escape(desktopInfo.dataDirectoryLabel)}</code><br><button type="button" class="secondary" data-desktop-action="open-data-folder">打开数据目录</button><p class="hint">完整备份前先退出软件，再保留整个数据目录。</p></div>` : ''}</div><p class="settings-troubleshooting">已保存设置但 OCS 仍无法搜题？<button type="button" class="text-button" data-tab="ocs">查看 OCS 使用与排查 →</button></p>`;
  if (state.settingsSave) {
    saveFeedback($('#settings-form'), state.settingsSave.kind, state.settingsSave.message);
    if (state.settingsSave.kind === 'success') { const button = $('#settings-form [type=submit]'); button.textContent = '✓ 已保存'; button.dataset.saveState = 'success'; }
  }
}

function privateMessage(value, submittedKey = '') {
  let message = String(value ?? '');
  if (submittedKey) message = message.split(submittedKey).join('[Key 已隐藏]');
  return message.replace(/\bsk-[a-zA-Z0-9_-]{12,}\b/g, '[Key 已隐藏]');
}
function connectionFeedback(kind, message, detail = '') {
  const node = $('#connection-status');
  if (!node) return;
  node.hidden = false;
  node.className = `connection-feedback ${kind ? `is-${kind}` : ''}`;
  node.innerHTML = `<strong>${escape(message)}</strong>${detail ? `<p>${escape(detail)}</p>` : ''}`;
}
const savedTime = () => new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' }).format(new Date());
function saveFeedback(form, kind, message) {
  const node = form?.querySelector('[data-save-feedback]');
  if (form?.id === 'settings-form') state.settingsSave = { kind, message };
  if (!node) return;
  node.hidden = false; node.className = `save-feedback is-${kind}`;
  node.textContent = message;
  node.setAttribute('role', kind === 'error' ? 'alert' : 'status');
}
function settingsChanged(form = $('#settings-form')) {
  if (!form || state.settingsBusy) return;
  saveFeedback(form, 'dirty', '有未保存的修改，请点击保存设置。');
  const button = form.querySelector('[type="submit"]');
  button.textContent = '保存设置'; delete button.dataset.saveState;
  const connection = $('#connection-status'); if (connection) connection.hidden = true;
}
function setModels(models, baseUrl) {
  state.modelIds = [...new Set(models.filter(model => typeof model === 'string' && model.trim() && model.length <= 200).map(model => model.trim()))].slice(0, 1000);
  state.modelListBaseUrl = baseUrl;
  const options = $('#model-options');
  if (options) options.innerHTML = state.modelIds.map(model => `<option value="${escape(model)}"></option>`).join('');
}
async function runSettingsAction(action, form = $('#settings-form')) {
  if (!form || state.settingsBusy) return;
  const model = form.elements.model;
  const modelRequired = model.required;
  // Listing models must work before the user knows a model ID. In this case an
  // empty input stays empty and PATCH keeps the previously saved model.
  if (action === 'models') model.required = false;
  const valid = action === 'clear-key' || form.reportValidity();
  model.required = modelRequired;
  if (!valid) return;
  const data = Object.fromEntries(new FormData(form));
  if (action === 'models' && !String(data.model || '').trim()) delete data.model;
  const submittedKey = String(data.apiKey || '').trim();
  const controls = [...form.querySelectorAll('button,input,select')].map(node => ({ node, disabled: node.disabled }));
  const pending = { save: '正在保存设置…', models: '正在保存设置并读取模型…', test: '正在保存设置并测试连接…', 'clear-key': '正在移除已保存的 Key…' }[action];
  const actionButton = form.querySelector(action === 'save' ? '[type="submit"]' : `[data-action="${{models:'read-models',test:'test-connection','clear-key':'clear-key'}[action]}"]`);
  const actionLabel = actionButton?.textContent;
  if (actionButton) actionButton.textContent = { save: '保存中…', models: '读取中…', test: '测试中…', 'clear-key': '移除中…' }[action];
  state.settingsBusy = true;
  form.setAttribute('aria-busy', 'true');
  for (const { node } of controls) node.disabled = true;
  connectionFeedback('pending', pending);
  saveFeedback(form, 'pending', '正在保存，请稍候…');
  let settingsSaved = false;
  try {
    // Keep this form in place. Re-rendering here would discard provider choices,
    // manually entered model names, and the model/test button busy state.
    const saved = await api('/api/settings', action === 'clear-key' ? { clearApiKey: true } : data, 'PATCH');
    if (!saved.settings || typeof saved.settings !== 'object') throw Object.assign(new Error('本地服务未返回有效设置，请刷新页面核对保存结果。'), { uncertain: true });
    state.settings = saved.settings;
    settingsSaved = true;
    saveFeedback(form, 'success', `✓ 设置已保存 · ${savedTime()}`);
    const saveButton = form.querySelector('[type="submit"]');
    saveButton.textContent = '✓ 已保存'; saveButton.dataset.saveState = 'success';
    form.elements.apiKey.value = '';
    $('#saved-key-status').textContent = state.settings.keyConfigured ? '已保存；留空保持原 Key' : '尚未配置';
    if (action === 'models') {
      const response = await api('/api/models');
      if (!Array.isArray(response.models)) throw new Error('平台返回的模型列表格式无效；设置已保存，可继续手填模型 ID');
      setModels(response.models.filter(model => typeof model === 'string' && privateMessage(model, submittedKey) === model), state.settings.baseUrl);
      connectionFeedback('success', state.modelIds.length ? `读取成功，发现 ${state.modelIds.length} 个模型` : '平台未返回可用模型', state.modelIds.length ? '点击模型名称输入框可查看候选项；你已填写的模型保持不变。' : '设置已保存。部分平台不开放模型列表，可根据服务商文档手填模型 ID。');
    } else if (action === 'test') {
      const response = await api('/api/test-connection', {});
      if (typeof response.answer !== 'string' || !response.answer.trim()) throw new Error('测试未获得有效的模型回复；设置已保存');
      const model = typeof response.model === 'string' ? response.model : state.settings.model;
      const elapsed = Number.isFinite(response.elapsedMs) && response.elapsedMs >= 0 ? ` · ${Math.round(response.elapsedMs)} ms` : '';
      connectionFeedback('success', `连接成功 · ${privateMessage(model, submittedKey)}${elapsed}`, `模型回复：${privateMessage(response.answer.trim().slice(0, 2000), submittedKey)}`);
    } else {
      connectionFeedback('success', action === 'clear-key' ? '已移除本机保存的 AI Key' : '设置已保存', action === 'clear-key' ? '已缓存题目仍可查询；AI 搜题需要重新配置 Key。' : '可读取模型列表、测试连接，或直接开始搜题。');
      toast(action === 'clear-key' ? 'Key 已移除' : '设置已保存，可以开始搜题');
    }
  } catch (error) {
    const message = settingsSaved && action === 'models' ? '设置已保存，未能读取模型列表' : settingsSaved && action === 'test' ? '设置已保存，连接测试未通过' : '操作未完成';
    connectionFeedback('error', message, privateMessage(error.message, submittedKey));
    if (!settingsSaved) {
      saveFeedback(form, 'error', `${error.uncertain ? '暂未收到保存确认' : '保存失败'}：${privateMessage(error.message, submittedKey)}`);
      const saveButton = form.querySelector('[type="submit"]');
      saveButton.textContent = '重试保存'; saveButton.dataset.saveState = 'error';
    }
  } finally {
    state.settingsBusy = false;
    form.removeAttribute('aria-busy');
    for (const { node, disabled } of controls) node.disabled = disabled;
    if (action !== 'save' && actionButton) actionButton.textContent = actionLabel;
    const clear = form.querySelector('[data-action="clear-key"]');
    if (clear) clear.disabled = !state.settings.keyConfigured;
  }
}
function renderBank() {
  $('#view').innerHTML = `${title('PERSONAL QUESTION BANK', '你的积累，随时可查。', '查看和修订已保存的答案，也可以导入自己的题库。')}${state.bankFeedback ? `<div class="save-feedback is-success" role="status">${escape(state.bankFeedback)}</div>` : ''}<div class="bank-toolbar"><form id="bank-search"><input name="q" value="${escape(state.query)}" placeholder="搜索题干" aria-label="搜索本地题库"><button type="submit" class="secondary">搜索</button></form><div><button class="secondary" data-action="import">导入 JSON</button><button class="secondary" data-action="export">导出题库</button></div></div><p class="hint">共 ${state.total} 道题目 · 每页 50 题 · 导入会更新相同题干、选项和题型的答案</p><div class="bank-list">${state.questions.length ? state.questions.map(item => `<article class="bank-item"><div class="bank-item-head"><span class="tag">${item.ai ? 'AI 参考' : '本地题目'}</span><span class="hint">${escape(item.sourceLabel)}</span></div><h2>${escape(item.question)}</h2>${item.options ? `<p class="options">${escape(item.options)}</p>` : ''}<p class="bank-answer">${escape(item.answer)}</p>${item.analysis ? `<p class="hint analysis-preview">${escape(item.analysis)}</p>` : ''}<div class="item-actions"><button class="text-button" data-action="edit" data-id="${item.id}">修订答案</button><button class="text-button danger" data-action="delete" data-id="${item.id}">删除</button></div></article>`).join('') : '<div class="empty"><span>▤</span><strong>这里等待你的第一道题</strong><p>导入已有题目，或完成一次 AI 搜题。</p></div>'}</div><div class="pagination"><button class="secondary" data-action="prev-page" ${state.page <= 1 ? 'disabled' : ''}>上一页</button><span>第 ${state.page} / ${Math.max(1, Math.ceil(state.total / 50))} 页</span><button class="secondary" data-action="next-page" ${state.page * 50 >= state.total ? 'disabled' : ''}>下一页</button></div>`;
}
function renderHistory() {
  const items = state.history.slice(0, 50);
  $('#view').innerHTML = `${title('QUERY HISTORY', '每次查询，都有迹可循。', '回看最近的成功查询，分清本地缓存与 AI 回答。')}<div class="history-toolbar"><p class="hint">最近 ${items.length} 条成功查询，最多显示 50 条。失败请求不在此列表中。</p><button type="button" class="secondary" data-action="refresh-history">刷新记录</button></div><div class="history-list">${items.length ? items.map((item, index) => `<details class="history-item"><summary><span class="history-question">${escape(item.question)}</span><span class="history-expand" aria-hidden="true">⌄</span><span class="history-meta"><span class="tag">${item.source === 'cache' ? '本地命中' : 'AI 回答'}</span><time>${escape(queryTime(item.created_at))}</time></span></summary><div class="history-detail"><p class="history-answer-label">当次参考答案</p><p class="history-answer">${escape(item.answer)}</p><div class="history-actions"><button type="button" class="text-button" data-action="copy-history-question" data-index="${index}">复制题目</button><button type="button" class="text-button" data-action="copy-history-answer" data-index="${index}">复制答案</button></div></div></details>`).join('') : '<div class="empty"><span>◷</span><strong>还没有查询记录</strong><p>成功查询后，题目、答案与时间会显示在这里。</p><button type="button" class="text-button" data-tab="search">开始搜题 →</button></div>'}</div>`;
}
function ocsHelpMarkup() {
  return `<details class="ocs-help"><summary><span><strong>遇到问题先这样检查</strong><small>连接失败、等待过久或配置失效</small></span><span class="ocs-help-chevron" aria-hidden="true">⌄</span></summary><div class="ocs-help-content"><p class="ocs-help-intro">本地软件没有使用时长或累计搜题次数限制，也不扣晨曦在线题库额度。未缓存的新题需要请求你配置的模型平台，接口费用、余额与限流以服务商为准。</p><dl><dt>OCS 显示“题库连接失败”</dt><dd>先看上方本地服务状态，再到 <button type="button" class="text-button" data-tab="settings">AI 设置</button> 点击“测试连接”，按返回的具体提示排查。OCS 有时会把模型接口报错也显示为“题库连接失败”，这不一定表示本地软件已经关闭。</dd><dt>已有题能查，新题却失败</dt><dd>已有题可能命中本地缓存；新题还需要模型服务正常。检查网络和服务商余额，确认 API 地址、模型 ID 与 Key 来自同一平台。使用中转站时，按该站提供的地址和模型 ID 填写。</dd><dt>一直等待，或提示请求过多</dt><dd>当前每次 AI 请求最多等待 60 秒，最多同时处理 4 个不同题目的 AI 请求。先用单题测试，等待当前请求结束后再试；在 OCS 中减少同时查询的题目数量，避免反复点击搜索。服务商也可能另有速度和并发限制。</dd><dt>重新配置后出现 401 或 Token 无效</dt><dd>重新生成会立即使旧 Token 失效。若已经重新生成，请把新的完整配置替换到 OCS 并保存；不要反复生成。旧版本若只在连接检测处显示 401，可先到官网更新客户端，再测试实际搜题。请自行保管完整配置，不要公开其中的 Token。</dd><dt>客户端无法启动，提示端口被占用</dt><dd>先退出正在运行的旧版客户端或旧版命令窗口，再打开一个客户端。服务地址为本机地址，只能供同一台电脑上的 OCS 使用；另一台电脑或手机无法通过自己的 127.0.0.1 访问它。</dd><dt>图片题无法查询</dt><dd>当前本地版只支持文字题。请提供完整文字题干、选项和题型；图片题需要使用支持图片的服务。</dd></dl><p class="ocs-help-footer">需要反馈问题时，可提供报错文字和客户端版本；请隐藏 API Key，以及完整 OCS 配置中的 Token。</p></div></details>`;
}
function renderOcs() {
  $('#view').innerHTML = `${title('CONNECT TO OCS', '让 OCS 使用你的本地题库', '题目先查本机缓存，未命中时调用你配置的 AI 模型。')}<div class="service-card ${serviceReady ? '' : 'is-offline'}" role="status"><span class="service-indicator"><span class="status-dot" aria-hidden="true"></span>${serviceReady ? '本地服务运行中' : '暂未连接本地服务'}</span><code>${escape(desktopInfo.serviceOrigin)}</code><button type="button" class="secondary" data-action="copy-service-address">复制地址</button><button type="button" class="text-button" data-action="refresh-service">重新检查</button></div><p class="service-hint">${desktopBridge ? '使用 OCS 时可最小化窗口，或点击顶部“后台运行”收起到系统托盘；点击右上角 × 会退出软件并停止本地接口。仅供同一台电脑使用，电脑睡眠或关机期间无法查询。' : '使用 OCS 时，请保持本地服务运行。仅关闭浏览器页面不会停止仍在运行的服务；停止服务、电脑睡眠或关机后无法查询。仅供同一台电脑使用。'}</p><div class="card"><ol class="steps"><li><span>1</span><div><strong>确认模型可用</strong><p>先在 <button type="button" class="text-button" data-tab="settings">AI 设置</button> 中保存服务商配置并测试连接；已有本地题目也可直接查询。</p></div></li><li><span>2</span><div><strong>生成并复制配置</strong><p>Token 只在生成时显示；重新生成将立即令旧 Token 失效。</p></div></li><li><span>3</span><div><strong>粘贴到 OCS 题库配置</strong><p>打开 OCS 的通用／全局设置 → 题库配置。已有其他题库时用 ### 分隔，再追加本地配置。脚本管理器需允许访问 127.0.0.1。</p></div></li></ol><div class="form-bottom"><span class="hint">${state.settings.ocsTokenConfigured ? '已生成过 Token；旧配置可继续使用' : '尚未生成 Token'}</span><button class="primary" data-action="generate-ocs" ${serviceReady ? '' : 'disabled'}>${state.settings.ocsTokenConfigured ? '重新生成配置' : '生成 OCS 配置'}</button></div>${state.ocsConfig ? `<label class="config-label">配置（请自行保管）<textarea id="ocs-config" readonly rows="12" spellcheck="false">${escape(state.ocsConfig)}</textarea></label><div class="form-bottom"><span class="hint">配置只在当前页面保留，关闭后需重新生成。</span><button class="secondary" data-action="copy-ocs">复制配置</button></div>` : ''}</div><p class="hint">服务地址不包含访问 Token；OCS 仍须使用上方生成的完整配置。当前本地版支持文字题，图片题会明确返回不支持。</p>${ocsHelpMarkup()}`;
}

function render() {
  document.querySelectorAll('[data-tab]').forEach(node => node.classList.toggle('active', node.dataset.tab === state.tab));
  ({ search: renderSearch, bank: renderBank, history: renderHistory, settings: renderSettings, ocs: renderOcs })[state.tab]();
}
async function loadBank() {
  const data = await api(`/api/questions?q=${encodeURIComponent(state.query)}&page=${state.page}`);
  state.questions = data.items; state.total = data.total; state.page = data.page;
}
async function selectTab(tab) {
  if (!['search', 'bank', 'history', 'settings', 'ocs'].includes(tab)) return;
  state.tab = tab;
  if (tab === 'bank') await loadBank();
  if (tab === 'search' || tab === 'history') state.history = (await api('/api/history')).items;
  if (tab === 'ocs') {
    try { const data = await api('/api/settings'); state.settings = data.settings; state.stats = data.stats; serviceReady = true; }
    catch (error) { serviceReady = false; renderOcs(); throw error; }
  }
  render();
}
async function copy(value) {
  if (!navigator.clipboard?.writeText) throw new Error('当前环境不支持自动复制，请选中内容手动复制');
  await navigator.clipboard.writeText(value); toast('已复制');
}
function downloadJson(value, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
document.addEventListener('click', async event => {
  const button = event.target.closest('button'); if (!button || button.disabled) return;
  try {
    if (button.dataset.desktopAction) { await desktopAction(button.dataset.desktopAction, button); return; }
    if (button.dataset.tab) { if (state.settingsBusy) { toast('正在处理 AI 设置，请稍候'); return; } await selectTab(button.dataset.tab); return; }
    const action = button.dataset.action;
    if (action === 'refresh-history') { button.disabled = true; state.history = (await api('/api/history')).items; renderHistory(); return; }
    if (action === 'copy-history-question' || action === 'copy-history-answer') { const item = state.history[Number(button.dataset.index)]; if (item) await copy(action === 'copy-history-question' ? item.question : item.answer); return; }
    if (action === 'copy-service-address') { await copy(desktopInfo.serviceOrigin); return; }
    if (action === 'refresh-service') { await selectTab('ocs'); return; }
    if (action === 'copy-answer') await copy(state.result.answer);
    if (action === 'copy-ocs') await copy(state.ocsConfig);
    if (action === 'generate-ocs') {
      if (state.settings.ocsTokenConfigured && !confirm('重新生成会立即使旧 OCS 配置失效，是否继续？')) return;
      button.disabled = true;
      const data = await api('/api/ocs/token', {}); state.ocsConfig = JSON.stringify(data.config, null, 2); state.settings.ocsTokenConfigured = true; renderOcs(); toast('配置已生成，请复制到 OCS');
    }
    if (action === 'clear-key') {
      if (!confirm('移除本机保存的 AI Key？已缓存题目仍可查询。')) return;
      await runSettingsAction('clear-key'); return;
    }
    if (action === 'read-models') { await runSettingsAction('models'); return; }
    if (action === 'test-connection') { await runSettingsAction('test'); return; }
    if (action === 'import') $('#import-file').click();
    if (action === 'export') {
      const data = await api('/api/questions/export'); downloadJson({ questions: data.questions }, `chenxi-local-${new Date().toISOString().slice(0, 10)}.json`); toast(data.truncated ? '题库超过上限，仅导出前 10,000 题' : `已发起 ${data.questions.length} 题的导出，请确认文件已保存`);
    }
    if (action === 'delete') {
      if (!confirm('删除这道本地题目？此操作无法撤销。')) return;
      state.stats = (await api(`/api/questions/${button.dataset.id}`, undefined, 'DELETE')).stats;
      await loadBank(); if (!state.questions.length && state.page > 1) { state.page--; await loadBank(); } renderBank(); toast('题目已删除');
    }
    if (action === 'edit') {
      const item = state.questions.find(row => row.id === Number(button.dataset.id));
      $('#edit-dialog').innerHTML = `<form id="edit-form" data-id="${item.id}"><h2>修订答案</h2><p>${escape(item.question)}</p><label>答案<textarea name="answer" rows="4" maxlength="20000" required>${escape(item.answer)}</textarea></label><label>解析<textarea name="analysis" rows="4" maxlength="20000">${escape(item.analysis)}</textarea></label><div data-save-feedback class="save-feedback" role="status" aria-live="polite" hidden></div><div class="form-bottom"><button type="button" class="secondary" data-action="close-edit">取消</button><button type="submit" class="primary">保存修订</button></div></form>`; $('#edit-dialog').showModal();
    }
    if (action === 'close-edit') $('#edit-dialog').close();
    if (action === 'prev-page' || action === 'next-page') { state.page += action === 'prev-page' ? -1 : 1; await loadBank(); renderBank(); }
  } catch (error) { toast(error.message); button.disabled = false; }
});
document.addEventListener('submit', async event => {
  const form = event.target; event.preventDefault();
  if (form.id === 'settings-form') { await runSettingsAction('save', form); return; }
  const submit = form.querySelector('[type=submit]'); const data = Object.fromEntries(new FormData(form));
  if (submit) submit.disabled = true;
  if (form.id === 'edit-form') {
    form.setAttribute('aria-busy', 'true'); submit.textContent = '保存中…';
    saveFeedback(form, 'pending', '正在保存题目修改…');
  }
  try {
    if (form.id === 'search-form') {
      if (state.busy) return;
      state.draft = data; state.busy = true; renderSearch();
      try { const response = await api('/api/search', data); state.result = response.result; state.stats = response.stats; state.history = (await api('/api/history')).items; }
      finally { state.busy = false; if (state.tab === 'search') renderSearch(); }
    }
    if (form.id === 'bank-search') { state.query = data.q; state.page = 1; await loadBank(); renderBank(); }
    if (form.id === 'edit-form') {
      const response = await api(`/api/questions/${form.dataset.id}`, data, 'PATCH');
      const item = state.questions.find(row => row.id === Number(form.dataset.id));
      if (item) Object.assign(item, { answer: data.answer.trim(), analysis: data.analysis.trim(), ai: false, sourceLabel: '本地修订' });
      state.stats = response.stats; state.bankFeedback = `✓ 题目已保存 · ${savedTime()}`;
      $('#edit-dialog').close(); renderBank(); toast('答案已保存');
    }
  } catch (error) {
    if (form.id === 'edit-form') { saveFeedback(form, 'error', `${error.uncertain ? '暂未收到保存确认' : '保存失败'}：${error.message}`); submit.textContent = '重试保存'; }
    else toast(error.message);
  }
  finally { form.removeAttribute('aria-busy'); if (submit) submit.disabled = false; }
});
document.addEventListener('invalid', event => {
  const field = event.target, form = field.form;
  if (!form || !['settings-form', 'edit-form'].includes(form.id) || form.querySelector(':invalid') !== field) return;
  field.setAttribute('aria-invalid', 'true');
  const label = field.labels?.[0]?.firstChild?.textContent?.trim() || '当前字段';
  saveFeedback(form, 'error', `未保存：请检查${label}。${field.validationMessage}`);
  const button = form.querySelector('[type="submit"]'); button.textContent = '检查后重新保存'; button.dataset.saveState = 'error';
}, true);
document.addEventListener('input', event => {
  if (event.target.closest('#search-form')) state.draft = Object.fromEntries(new FormData($('#search-form')));
  event.target.removeAttribute('aria-invalid');
  if (event.target.closest('#settings-form')) settingsChanged();
  if (event.target.closest('#edit-form')) { const form = event.target.form; saveFeedback(form, 'dirty', '修改尚未保存。'); form.querySelector('[type="submit"]').textContent = '保存修订'; }
  if (event.target.id === 'settings-base-url' && event.target.value !== state.modelListBaseUrl) setModels([], '');
});
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && state.tab === 'search' && !state.busy) { event.preventDefault(); $('#search-form')?.requestSubmit(); }
});
document.addEventListener('change', event => {
  if (event.target.id !== 'provider') return;
  const providers = { deepseek: ['https://api.deepseek.com/v1', 'deepseek-flash'], siliconflow: ['https://api.siliconflow.cn/v1', 'deepseek-ai/DeepSeek-V4-Flash'], dashscope: ['https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen3.7-plus'], ollama: ['http://127.0.0.1:11434/v1', 'qwen3:8b'] };
  const preset = providers[event.target.value];
  if (preset) { const form = $('#settings-form'); form.elements.baseUrl.value = preset[0]; form.elements.model.value = preset[1]; }
  settingsChanged();
  setModels([], '');
  const help = $('#provider-help');
  if (help) help.textContent = event.target.value === 'relay' ? '中转站请手填其提供的 API 地址与模型 ID，再填写该中转站发放的 Key。可使用下方按钮读取模型与实测连接。' : event.target.value === 'custom' ? '直接手填服务商提供的 API 地址和模型 ID。切换平台时，请确认当前保存的 Key 属于对应的平台。' : '已快捷填写地址和示例模型，可按服务商实际支持情况修改。切换平台时，请确认 Key 来自对应的平台。';
});
$('#import-file').addEventListener('change', async event => {
  const file = event.target.files[0]; if (!file) return;
  try {
    if (file.size > 4 * 1024 * 1024) throw new Error('导入文件不能超过 4 MiB');
    const parsed = JSON.parse(await file.text()); const questions = Array.isArray(parsed) ? parsed : parsed.questions;
    if (!Array.isArray(questions)) throw new Error('请选择题目数组或包含 questions 数组的 JSON 文件');
    if (!confirm(`将导入 ${questions.length} 道题目，相同题目的答案会更新。是否继续？`)) return;
    const data = await api('/api/questions/import', { questions }); state.stats = data.stats; state.page = 1; await loadBank(); if (state.tab === 'bank') renderBank(); toast(`已导入 ${data.imported} 题`);
  } catch (error) { toast(error instanceof SyntaxError ? '文件不是有效的 JSON' : error.message); }
  finally { event.target.value = ''; }
});
await initDesktop();
try { const data = await api('/api/settings'); state.settings = data.settings; state.stats = data.stats; serviceReady = true; state.history = (await api('/api/history')).items; render(); }
catch (error) { $('#view').innerHTML = `${title('LOCAL SERVICE', '暂时无法连接本地服务', error.message)}<p>请重新打开题库程序。使用源码版时，请确认本地服务正在运行。</p>`; }
