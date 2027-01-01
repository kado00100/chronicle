// 日本語の文を文節で区切る。1=良い切れ目、2=空きが大きいときだけ使う切れ目
const OPEN=/[「『（【〔〈《([]/, CLOSE=/[、。，．！？!?）」』】〕〉》…‥・：；:;,.)\]―—ー％%]/;
const KANJI=/[\u3400-\u9fff々〆ヶ]/, KATA=/[ァ-ヺー]/, HIRA=/[ぁ-ゖ]/;
function units(raw){const u=[];const re=/\{icon:[^}]*\}|\{\d+\}|\\.|\*|\u200b|[\s\S]/gu;let m;
 while(m=re.exec(raw)){const r=m[0],i=m.index;if(r==='*'||r==='\u200b')continue;
  let c=r;if(r.startsWith('{icon'))c='\ufffc';else if(/^\{\d/.test(r)){const n=raw.slice(re.lastIndex).replace(/^\*+/,'');c=/^(人|つ|VP|月|枚|体|年|回|個|\/)/.test(n)?'3':'甲'}else if(r.length===2&&r[0]==='\\')c=r[1];
  u.push({c,i,r})}return u}
function seams(raw,tk){const u=units(raw);const text=u.map(x=>x.c.length>1?'〓':x.c).join('');const cut=new Map();
 let pos=0;for(const line of text.split(/(\n)/)){if(line==='\n'){pos++;continue}
  for(const sent of line.split(/(?<=[。！？」])/)){ if(!sent)continue;
  const T=tk.tokenize(sent);let at=pos;let p=null,pp=null;let start=at;
  for(let k=0;k<T.length;k++){const t=T[k],s=t.surface_form,f=s[0];let b=0;const next=T[k+1];
   if(p){const ps=p.surface_form,l=ps.at(-1),pos0=t.pos,d=t.pos_detail_1;
    const indep=(pos0==='名詞'&&d!=='接尾'&&d!=='非自立'&&!CLOSE.test(f))||((pos0==='動詞'||pos0==='形容詞')&&d==='自立')||['副詞','連体詞','接続詞','感動詞','接頭詞'].includes(pos0)||f==='\ufffc'||OPEN.test(f);
    if(OPEN.test(l)||/^[ァィゥェォャュョッー\s]/.test(f))b=0;
    else if(CLOSE.test(f)&&!OPEN.test(f))b=0;
    else if(f==='\ufffc')b=1;
    else if(l==='\ufffc')b=0;
    else if(/[、。！？，…：；]/.test(l))b=1;
    else if(OPEN.test(f))b=/[（(]/.test(f)?1:1;
    else if(/[）」』】]/.test(l))b=indep?1:0;
    else if(/[・＝]/.test(l))b=2;
    else if(/[―—]/.test(l))b=1;
    else if(p.pos==='接頭詞')b=0;
    else if(pos0==='名詞'&&d==='非自立')b=(/^(の|ん)$/.test(s)||p.pos==='名詞'&&!/副詞可能/.test(p.pos_detail_1))?0:2;
    else if(pos0==='動詞'&&d==='非自立')b=/[てで]$/.test(ps)&&p.pos==='助詞'?2:0;
    else if(pos0==='形容詞'&&d==='非自立')b=p.pos==='助詞'?2:0;
    else if(indep){b=1;
     const pn=p.pos==='名詞',n=pos0==='名詞';
     if(pn&&n)b=(p.pos_detail_1==='副詞可能'||p.pos_detail_1==='代名詞')&&!(KANJI.test(l)&&KANJI.test(f))?1:(p.pos_detail_1==='数'||d==='数')?0:(ps.length>=2&&s.length>=2)?2:0;
     else if(pn&&pos0==='動詞'&&/^(する|できる|なさる|致す|いたす|くださる|される)$/.test(t.basic_form))b=0;
     else if(pn&&pos0==='動詞')b=p.pos_detail_1==='副詞可能'||p.pos_detail_1==='形容動詞語幹'?1:(KANJI.test(f)||l==='甲'?1:2);
     else if(p.pos==='動詞'&&(pos0==='動詞'||n)&&/連用形$/.test(p.conjugated_form)&&!/連用タ/.test(p.conjugated_form))b=(s.length+ps.length>6)?2:0;
     else if(p.pos==='連体詞')b=/^(この|その|あの|どの|我が|わが|ある)$/.test(ps)?0:1;
     if(ps==='で'&&/^(ある|ない)$/.test(t.basic_form)||/^(ある|あり|あっ|あろ)/.test(s)&&/で(は|も)$/.test((pp?pp.surface_form:'')+ps))b=2;
     if(/^(ある|ない|いる)$/.test(t.basic_form)&&b===1&&!/[はがもにを]$/.test(ps))b=2;
     if(ps==='の'&&/^(よう)/.test(s))b=2;
     if(/^(っ|ッ|ゃ|ゅ|ょ|ン|ん|ー)/.test(s))b=0;
     if(/[っッ]$/.test(ps))b=0;
    }
    else if(pos0==='助動詞'&&/^(だろ|でしょ|らし)/.test(s))b=2;
    else if(pos0==='助詞'&&/^(について|によって|に対して|として|にとって|かも|という|ばかり|だけ|ながら|くらい|ほど)/.test(s)&&HIRA.test(l))b=2;
    // 1文字だけの行頭・行末を避ける
    if(b&&at-start<2&&!/[、。]/.test(l))b=b===1&&at-start<1?0:b===1?2:0;
   }
   // 3＝長いかたまりの中でだけ使う切れ目
   if(p&&!b&&!CLOSE.test(f)&&!OPEN.test(p.surface_form.at(-1))&&p.surface_form.at(-1)!=='\ufffc'){const ps=p.surface_form,rest=sent.slice(at-pos);
    if(p.pos==='連体詞'&&/^(この|その|あの|どの|我が|わが)$/.test(ps))b=3;
    else if(/^(であっ|である|であり|であろ|でありま|でした)/.test(rest)&&p.pos==='名詞')b=3;
    else if(/^の(である|であっ|であり|だった|です|だろう)/.test(rest)&&!/^の$/.test(ps))b=3;
    else if(ps==='ば'&&/^(なり|なら)/.test(rest))b=3;
    else if(/^(において|について|によって|によれば|にとって|に対して|に対する|にわたって|における|をめぐる|をめぐって|をもって|として)/.test(rest)&&s.length>1)b=3;
    else if(p.pos==='動詞'&&t.pos==='動詞'&&/連用形/.test(p.conjugated_form)&&ps.length>=3&&/^(はじめ|始め|続け|つづけ|終え|出し|上げ|合わせ|合い)/.test(s))b=3;
    else if(t.pos==='名詞'&&p.pos==='名詞'&&/^(トークン|カード|マーカー|プレイヤー|タイル|トラック|キューブ|スペース|アクション|スペース)$/.test(s)&&!/^[全各甲]$/.test(ps))b=3;
   }
   if(b&&/[A-Za-z0-9 ]/.test(p?p.surface_form.at(-1):'')&&/[A-Za-z0-9 ]/.test(f))b=0;
   if(b){cut.set(at,b);if(b<3)start=at}
   at+=s.length;pp=p;p=t}
  if(pos>0&&text[pos-1]!=='\n'&&!CLOSE.test(text[pos]||'')&&/[。！？]/.test(text[pos-1]))cut.set(pos,1);
  pos+=sent.length}}
 // 長さ6文字以上のかたまりだけ、3の切れ目で分ける
 const w=(a,z)=>[...text.slice(a,z)].reduce((n,c)=>n+(c==='\ufffc'?1.8:c.charCodeAt(0)<0x250?.5:1),0);
 const ends=[0,...[...cut].filter(([i,b])=>b<3||text[i-1]==='\n').map(x=>x[0]),...[...text].flatMap((c,i)=>c==='\n'?[i+1]:[]),text.length].sort((a,b)=>a-b);
 for(const [i,b] of [...cut])if(b===3){const z=ends.find(x=>x>i)??text.length,a=ends.filter(x=>x<=i).at(-1)??0;
  if(w(a,z)<6||w(a,i)<2||w(i,z)<3)cut.delete(i)}
 return {u,text,cut}}
module.exports={seams,units};
