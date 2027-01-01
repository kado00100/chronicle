// 日本語の全文を文節で区切り、切れ目の位置を content/literals.ja.json の "breaks" に書く。
// 訳文を直したら動かし直す（動かさなくても、直した文は簡易な規則で区切られる）。
//   node tools/ja-breaks/build.cjs <kuromoji.js のフォルダ>
// 辞書つきの解析器 https://github.com/takuyaa/kuromoji.js が要る（アプリには入れない）。
const fs = require('fs');
const path = require('path');
const { seams } = require('./seams.cjs');
const dir = path.resolve(process.argv[2]);
const content = path.join(__dirname, '../../content');
const read = (f) => JSON.parse(fs.readFileSync(path.join(content, f), 'utf8'));
const hash = (t) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
};
require(dir)
  .builder({ dicPath: path.join(dir, 'dict') })
  .build((err, tokenizer) => {
    if (err) throw err;
    const texts = new Set();
    const add = (v) => {
      if (typeof v === 'string') /[\u3040-\u30ff\u3400-\u9fff]/.test(v) && texts.add(v);
      else if (v && typeof v === 'object') Object.values(v).forEach(add);
    };
    for (const s of ['cost-of-disease', 'a-time-of-war', 'fear-of-the-unknown'])
      add(read(`${s}/strings.ja.json`));
    add(read('ui.ja.json'));
    const literals = read('literals.ja.json');
    add(literals.exact);
    add(literals.sub);
    const breaks = {};
    for (const text of texts) {
      const { u, cut } = seams(text, tokenizer);
      let code = '';
      let from = 0;
      for (const at of [...cut.keys()].sort((a, b) => a - b)) {
        if (!u[at]) continue;
        let gap = u[at].i - from;
        from = u[at].i;
        for (; gap >= 35; gap -= 35) code += '~';
        code += gap.toString(36);
      }
      const key = hash(text);
      if (key in breaks) throw new Error(`hash collision: ${text}`);
      if (code) breaks[key] = code;
    }
    literals.breaks = breaks;
    fs.writeFileSync(
      path.join(content, 'literals.ja.json'),
      JSON.stringify(literals, null, 1).replace(
        /"breaks": \{[^}]*\}/,
        (m) => '"breaks": ' + JSON.stringify(breaks),
      ) + '\n',
    );
    console.log(texts.size, 'texts');
  });
