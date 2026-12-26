// 检查报告：算结论，写成可以整份贴进聊天的中文文字
const DECIDING = ['tools', 'resume', 'write', 'command']; // 这几项不通过，说明做法 A 不行
const RECORD_ONLY = ['skill', 'usage']; // 只作记录，不影响结论

export function conclude(items) {
  if (items.some(({ id, result }) => DECIDING.includes(id) && result === '不通过')) return '改用做法 B';
  if (items.some(({ id, result }) => !RECORD_ONLY.includes(id) && result !== '通过')) return '没有完成，需要重跑';
  return '可以用做法 A';
}

// 抹掉个人信息。secrets 是已知的值，其余按样子认
export function redact(text, secrets = []) {
  let clean = text;
  const known = secrets.filter(secret => typeof secret === 'string' && (secret.length > 2 || /[^\x00-\x7f]/.test(secret)));
  for (const secret of known.sort((a, b) => b.length - a.length)) clean = clean.replaceAll(secret, '〔已隐去〕');
  return clean
    // file 网址就是文件路径；文件路径里可能有空格，所以一直删到引号或行尾
    .replace(/\bfile:\/\/[^"'“”\n]*/gi, '〔路径〕')
    // 网址去掉主机和参数，留下接口路径
    .replace(/\w+:\/\/[^\s/?#"'“”，。）]*/g, '〔网址〕')
    .replace(/(〔网址〕[^\s?#"'“”，。）]*)[?#][^\s"'“”，。）]*/g, '$1')
    .replace(/[^\s"'<>，。：（）]+@[\w-]+(\.[\w-]+)+/g, '〔邮箱〕')
    // 盘符、网络共享（\\主机 和 //主机/共享），以及主目录已换成〔已隐去〕的路径
    .replace(/(?:\b[A-Za-z]:[\\/]|\\\\(?=[^\s\\/])|(?<![\w.:])\/\/(?=[^\s/]+\/)|〔已隐去〕[\\/])[^"'“”\n]*/g, '〔路径〕')
    // 只认系统目录开头的，/v1/responses 这类接口路径不算
    .replace(/(?<![\w.])(?:\/[a-z])?\/(?:home|Users|root|tmp|var|private|mnt|media|opt|etc|usr)\b[^"'“”\n]*/g, '〔路径〕');
}

// facts 是运行环境（名称 → 值），notes 是要用户留意的事
export function renderReport({ items, conclusion }, { facts, notes = [], secrets = [] }) {
  const shown = ({ id, result }) => (RECORD_ONLY.includes(id) && result === '通过' ? '只作记录' : result);
  const text = [
    '# KI Arch 检查报告',
    '',
    `结论：**${conclusion}**`,
    '',
    '请把这份报告整份发回来。',
    '',
    '## 每项结果',
    '',
    ...items.map((item, index) => `${index + 1}. ${item.title}：**${shown(item)}**。${item.detail}`),
    ...(notes.length ? ['', '## 请留意', '', ...notes.map(note => `- ${note}`)] : []),
    '',
    '## 运行环境',
    '',
    ...Object.entries(facts).map(([name, value]) => `- ${name}：${value}`),
    '',
  ].join('\n');
  return redact(text, secrets);
}
