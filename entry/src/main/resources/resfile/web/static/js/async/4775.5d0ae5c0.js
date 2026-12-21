"use strict";(Array.isArray(self.webpackChunkdeepseek_app_replica)?self.webpackChunkdeepseek_app_replica:self.webpackChunkdeepseek_app_replica=[]).push([[4775],{7156(e,t,r){var a=r(5904),n=r.n(a),o=r(6944),i=r(5118),s=r(411),l=r(4545),c=r(6098),d=r(2477),p=r(8760),h=r(6192),u=Object.defineProperty,m=Object.defineProperties,g=Object.getOwnPropertyDescriptors,k=Object.getOwnPropertySymbols,x=Object.prototype.hasOwnProperty,f=Object.prototype.propertyIsEnumerable,b=(e,t,r)=>t in e?u(e,t,{enumerable:!0,configurable:!0,writable:!0,value:r}):e[t]=r,w=(e,t)=>{for(var r in t||(t={}))x.call(t,r)&&b(e,r,t[r]);if(k)for(var r of k(t))f.call(t,r)&&b(e,r,t[r]);return e},v=(e,t)=>m(e,g(t));const y=e=>e.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;"),$=e=>{let t=e.trim();if(t){/^[a-zA-Z]+:\/\//.test(t)||t.startsWith("mailto:")||(t=`https://${t}`);try{const e=new URL(t);return["http:","https:","mailto:"].includes(e.protocol)?e.toString():void 0}catch(e){return}}},C=e=>{if(e.siteName&&e.siteName.trim())return e.siteName.trim();try{return new URL(e.url).hostname.replace(/^www\./,"")}catch(t){return e.url}},z=["#4d6bfe","#7c5cff","#e0603c","#17a673","#d99a1a","#3b82c4","#d0548b"],A=e=>{let t=0;for(let r=0;r<e.length;r++)t=31*t+e.charCodeAt(r)>>>0;return z[t%z.length]},j=e=>{const t=e.trim();return t?Array.from(t)[0].toUpperCase():"·"},B=(e,t=4)=>0===e.length?"":`<span class="site-stack">${e.slice(0,t).map(e=>{const t=C(e);return`<span class="site-dot" style="background:${A(t)}" aria-hidden="true">${y(j(t))}</span>`}).join("")}</span>`,S=e=>0===e.length?"":e.map(e=>{const t=C(e),r=$(e.url),a=e.title||e.url,n=e.snippet?`<span class="source-snippet">${y(e.snippet)}</span>`:"",o=`<span class="source-avatar" style="background:${A(t)}" aria-hidden="true">${y(j(t))}</span><span class="source-body"><span class="source-site">${y(t)}</span><span class="source-title">${y(a)}</span>${n}</span>`;return r?`<a class="source-item" href="${y(r)}" target="_blank" rel="noopener noreferrer">${o}</a>`:`<span class="source-item">${o}</span>`}).join(""),M=e=>e>=1048576?`${(e/1048576).toFixed(1)} MB`:e>=1024?`${Math.round(e/1024)} KB`:`${e} B`,T=e=>new Promise((t,r)=>{const a=new FileReader;a.onload=()=>t(String(a.result)),a.onerror=()=>r(a.error),a.readAsDataURL(e)}),L=(e,t)=>{if(!e||"object"!=typeof e)return;const r=e;if(t(r),Array.isArray(r.children))for(const e of r.children)L(e,t)},P=(e,t,r)=>{const a=r.katex;if(a)try{const n=a.renderToString(e,{throwOnError:!0,strict:!1,displayMode:t});return r.usedKatex=!0,n}catch(e){}return`<code class="ds-markdown-math-fallback">${y(e)}</code>`},I=(e,t)=>Array.isArray(e)?e.map(e=>q(e,t)).join(""):"",q=(e,t)=>{switch(e.type){case"text":return("string"==typeof e.value?e.value:"").split(/\r?\n/).map(y).join("<br>");case"break":return"<br>";case"emphasis":return`<em>${I(e.children,t)}</em>`;case"strong":return`<strong>${I(e.children,t)}</strong>`;case"delete":return`<del>${I(e.children,t)}</del>`;case"inlineCode":return`<code>${y("string"==typeof e.value?e.value:"")}</code>`;case"inlineMath":return P("string"==typeof e.value?e.value:"",!1,t);case"html":{const t="string"==typeof e.value?e.value:"";return/^<br\s*\/?>$/i.test(t)?"<br>":`<span class="ds-markdown-html">${y(t)}</span>`}case"link":{const r=$("string"==typeof e.url?e.url:""),a=I(e.children,t);if(!r||r.startsWith("mailto:"))return a;const n="string"==typeof e.title&&e.title?` title="${y(e.title)}"`:"";return`<a href="${y(r)}"${n} target="_blank" rel="noopener noreferrer">${a}</a>`}case"image":{const t=$("string"==typeof e.url?e.url:""),r="string"==typeof e.alt?e.alt:"";return t?`<a href="${y(t)}" target="_blank" rel="noopener noreferrer">${y(r||t)}</a>`:y(r)}case"citation":{const t=e.source;if(!t)return"";const r=$(t.url),a=y(t.title||t.url),n=y(String(t.index));return r?`<a class="ds-markdown-cite" href="${y(r)}" title="${a}" target="_blank" rel="noopener noreferrer">${n}</a>`:`<span class="ds-markdown-cite" title="${a}">${n}</span>`}default:return""}},N=(e,t)=>{switch(e.type){case"paragraph":return`<p class="ds-markdown-paragraph">${I(e.children,t)}</p>`;case"heading":{const r="number"==typeof e.depth?Math.min(6,Math.max(1,e.depth)):1;return`<h${r}>${I(e.children,t)}</h${r}>`}case"blockquote":return`<blockquote>${_(e.children,t)}</blockquote>`;case"list":return((e,t)=>{const r=!0===e.ordered,a=r?"ol":"ul";return`<${a}${r&&"number"==typeof e.start&&e.start>1?` start="${e.start}"`:""}>${(Array.isArray(e.children)?e.children:[]).map(e=>{const r=e.checked,a="boolean"==typeof r;return`<li${a?' class="ds-markdown-task-list-item"':""}>${a?`<span class="ds-markdown-task-checkbox">${r?"☑  ":"□  "}</span>`:""}${(Array.isArray(e.children)?e.children:[]).map(e=>N(e,t)).join("")}</li>`}).join("")}</${a}>`})(e,t);case"table":return((e,t)=>{const r=Array.isArray(e.children)?e.children:[],a=r[0],n=r.slice(1),o=Array.isArray(null==a?void 0:a.children)?a.children.length:0,i=(e,r)=>`<${r}>${I(e.children,t)}</${r}>`;return`<div class="markdown-table-wrapper"><table>${a?`<thead><tr>${a.children.map(e=>i(e,"th")).join("")}</tr></thead>`:""}${n.length?`<tbody>${n.map(e=>{const t=Array.isArray(e.children)?e.children:[],r=Array.from({length:Math.max(0,o-t.length)},()=>"<td></td>").join("");return`<tr>${t.map(e=>i(e,"td")).join("")}${r}</tr>`}).join("")}</tbody>`:""}</table></div>`})(e,t);case"code":return((e,t)=>{const r="string"==typeof e.value?e.value:"",a="string"==typeof e.lang?e.lang:"",o=t.labels;if("mermaid"===a.toLowerCase()){const e=t.diagrams.get(r);if(e&&(e.dark||e.light)){const t=e.dark?`<div class="mermaid-diagram mermaid-dark">${e.dark}</div>`:"",a=e.light?`<div class="mermaid-diagram mermaid-light">${e.light}</div>`:"",n=e.dark&&e.light?`${t}${a}`:`<div class="mermaid-diagram mermaid-always">${e.dark||e.light}</div>`;return`<div class="md-code-block mermaid-block"><div class="md-code-block-banner"><span class="code-lang">mermaid</span><button type="button" class="copy-code" data-copy-code data-copied-label="${y(o.copied)}"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5.5 5.5V3.2C5.5 2.54 6.04 2 6.7 2h6.1c.66 0 1.2.54 1.2 1.2v6.1c0 .66-.54 1.2-1.2 1.2h-2.3M3.2 5.5h6.1c.66 0 1.2.54 1.2 1.2v6.1c0 .66-.54 1.2-1.2 1.2H3.2C2.54 14 2 13.46 2 12.8V6.7c0-.66.54-1.2 1.2-1.2Z" stroke="currentColor" stroke-width="1.3"/></svg><span>${y(o.copy)}</span></button></div>${n}<pre class="mermaid-source" hidden>${y(r)}</pre></div>`}}let s=y(r);const l=(0,i.Pb)(a);if(l&&(0,i.iB)(l))try{s=n().highlight(r,n().languages[l],l)}catch(e){s=y(r)}const c=a||"text";return`<div class="md-code-block"><div class="md-code-block-banner"><span class="code-lang">${y(c)}</span><button type="button" class="copy-code" data-copy-code data-copied-label="${y(o.copied)}"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5.5 5.5V3.2C5.5 2.54 6.04 2 6.7 2h6.1c.66 0 1.2.54 1.2 1.2v6.1c0 .66-.54 1.2-1.2 1.2h-2.3M3.2 5.5h6.1c.66 0 1.2.54 1.2 1.2v6.1c0 .66-.54 1.2-1.2 1.2H3.2C2.54 14 2 13.46 2 12.8V6.7c0-.66.54-1.2 1.2-1.2Z" stroke="currentColor" stroke-width="1.3"/></svg><span>${y(o.copy)}</span></button></div><pre><code class="language-${y(l||c)}">${s}</code></pre></div>`})(e,t);case"math":return`<div class="ds-markdown-math">${P("string"==typeof e.value?e.value:"",!0,t)}</div>`;case"thematicBreak":return"<hr>";case"html":{const t="string"==typeof e.value?e.value:"";return/^<br\s*\/?>$/i.test(t)?"<br>":`<span class="ds-markdown-html">${y(t)}</span>`}default:return""}},_=(e,t)=>Array.isArray(e)?e.map(e=>N(e,t)).join(""):"",O=async(e,t,r)=>{if(!e.trim())return"";const a=(0,c.H)(e,{sources:t,disableLink:!1});return await(async(e,t)=>{let r=!1;const a=new Set,n=[];L(e,e=>{if("inlineMath"!==e.type&&"math"!==e.type||(r=!0),"code"===e.type&&"string"==typeof e.value){const r="string"==typeof e.lang?e.lang:"";if("mermaid"===r.toLowerCase())return void(t.diagramsEnabled&&!t.diagrams.has(e.value)&&n.push(e.value));const o=(0,i.Pb)(r);o&&!(0,i.iB)(o)&&a.add(o)}}),r&&await(async e=>{if(void 0!==e.katex)return e.katex;try{e.katex=await Promise.resolve((0,s.G)())}catch(t){e.katex=null}return e.katex})(t),await Promise.all([...a].map(async e=>{try{await(0,i.nQ)(e)}catch(e){}}));for(const e of n){const r={};try{const t=await(0,l.m)(e,!0,()=>!1);t&&(r.dark=t)}catch(e){}try{const t=await(0,l.m)(e,!1,()=>!1);t&&(r.light=t)}catch(e){}t.diagrams.set(e,r)}})(a,r),`<div class="ds-markdown">${_(a.children,r)}</div>`},R=(e,t,r,a="")=>r.length>0?`<details class="tool-row"><summary><span class="tool-icon">${e}</span><span>${y(t)}</span>${B(r,4)}</summary>${a}<div class="source-panel tool-source-panel">${S(r)}</div></details>`:`<div class="tool-row"><span class="tool-icon">${e}</span><span>${y(t)}</span>${a}</div>`,D='<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6.7 9.3a2.8 2.8 0 0 0 4 0l2-2a2.8 2.8 0 0 0-4-4l-.9.9M9.3 6.7a2.8 2.8 0 0 0-4 0l-2 2a2.8 2.8 0 0 0 4 4l.9-.9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',F='<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 2.2h5l3 3v8.6H4V2.2Z" stroke="currentColor" stroke-width="1.3"/><path d="M9 2.2v3h3M5.8 8h4.4M5.8 10.4h4.4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',E='<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6.4" stroke="currentColor" stroke-width="1.3"/><path d="M8 4.8v3.9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.1" r=".8" fill="currentColor"/></svg>',H=(e,t)=>{const r=t.labels.searchCount(e.results.length);return R('<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="7.2" cy="7.2" r="4.6" stroke="currentColor" stroke-width="1.4"/><path d="m10.8 10.8 3.2 3.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',r,e.results)},V=(e,t)=>{const r=e.results.length?e.results:e.pages.filter(e=>e.url).map((e,t)=>{var r;return{url:null!=(r=e.url)?r:"",title:e.title||e.url||"",siteName:"",publishedAt:null,snippet:null,siteIcon:null,index:t+1}}),a=e.pages.length?`<span class="tool-hint">${y(e.pages.map(e=>e.title||e.url||"").filter(Boolean).slice(0,3).join(" · "))}</span>`:"";return R(D,t.labels.openCount(e.pages.length),r,a)},W=(e,t)=>{const r=e.patterns.map(e=>e.pattern).filter(Boolean),a=r.length?`<span class="tool-hint">${y(r.join(" · "))}</span>`:"";return`<div class="tool-row"><span class="tool-icon">${F}</span><span>${y(t.labels.findCount(e.patterns.length))}</span>${a}</div>`},U=e=>{var t,r;return(null!=(r=null==(t=e.externalSearch)?void 0:t.results)?r:[]).map((e,t)=>{var r;let a=null!=(r=e.siteName)?r:"";if(!a)try{a=new URL(e.url).hostname.replace(/^www\./,"")}catch(e){a=""}return{url:e.url,title:e.title,siteName:a,publishedAt:e.publishedAt,snippet:e.summary||e.snippet||null,siteIcon:e.siteIcon,index:t+1}})},Z=async(e,t)=>{var r;const a=null!=(r=e.files)?r:[],n=[];let o=0;for(const e of a){let r=!1;if(e.isImage)try{const a=await t(e.id);if(a&&a.size<=8388608&&o+a.size<=25165824){const t=await T(a);o+=a.size,n.push(`<img class="attach-img" src="${t}" alt="${y(e.name)}" loading="lazy">`),r=!0}}catch(e){r=!1}r||n.push(`<span class="file-chip">${F}<span class="file-name">${y(e.name)}</span><span class="file-size">${y(M(e.size))}</span></span>`)}const i=n.filter(e=>e.startsWith("<img")).join(""),s=n.filter(e=>!e.startsWith("<img")).join(""),l=i||s?`<div class="user-attachments">${i?`<div class="attach-images">${i}</div>`:""}${s?`<div class="attach-files">${s}</div>`:""}</div>`:"",c=e.content?`<div class="user-text">${y(e.content)}</div>`:"";return l||c?`<div class="msg user"><div class="user-bubble">${l}${c}</div></div>`:""},K=async(e,t)=>{const r=(0,h.E3)(e,!1),a=(0,p.C)(e),n=Date.now(),o=await(async(e,t,r)=>{const a=e.steps;if(0===a.length)return"";const n=a.some(e=>"thinking"===e.type),o=(0,h.ee)(a,r),i=n?null!==o?t.labels.thoughtDuration(o):t.labels.thought:t.labels.thoughtProcess,s=[];for(const r of a){if("thinking"===r.type){const e=r.blocks.map(e=>e.thinking).filter(Boolean).join("\n\n");if(e.trim()){const r=await O(e,void 0,t);s.push(`<div class="thinking-markdown">${r}</div>`)}continue}if("search"!==r.type)if("open"!==r.type)if("find"!==r.type){if("read_link"===r.type){const e=r.links.filter(e=>e.url).map((e,t)=>{var r;return{url:null!=(r=e.url)?r:"",title:e.title||e.url||"",siteName:"",publishedAt:null,snippet:null,siteIcon:null,index:t+1}});s.push(R(D,t.labels.readLinkCount(r.links.length),e));continue}if("text"===r.type){const a=await O(r.markdown,e.sources,t);a&&s.push(`<div class="preamble">${a}</div>`)}}else s.push(W(r,t));else s.push(V(r,t));else s.push(H(r,t))}return`<details class="process" open><summary><span class="process-icon"><svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 2.4c.55 3.36 1.48 4.95 5.1 5.6-3.62.65-4.55 2.24-5.1 5.6-.55-3.36-1.48-4.95-5.1-5.6 3.62-.65 4.55-2.24 5.1-5.6Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M15.2 12.1c.25 1.5.68 2.2 2.3 2.5-1.62.3-2.05 1-2.3 2.5-.25-1.5-.68-2.2-2.3-2.5 1.62-.3 2.05-1 2.3-2.5Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg></span><span>${y(i)}</span><span class="process-chevron"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6.2 4 4 4-4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span></summary><div class="process-body">${s.join("")}</div></details>`})(r,t,n),i=[];if("response"===(null==a?void 0:a.presentation)){const e=await O(a.text,void 0,t);e&&i.push(e)}else if(r.answer){const e=await O(r.answer.markdown,r.sources,t);e&&i.push(e),a&&i.push(`<div class="reply-notice">${E}<span>${y(a.text)}</span></div>`)}else a&&i.push(`<div class="reply-notice">${E}<span>${y(a.text)}</span></div>`);if(!o&&0===i.length)return"";const s=((e,t)=>{var r;const a=new Map,n=[];for(const o of[...e.searchResults,...e.sources,...U(t)]){if(!o||!o.url)continue;const e=a.get(o.url);if(void 0===e){a.set(o.url,n.length),n.push(o);continue}const t=n[e];n[e]=v(w({},t),{title:t.title&&t.title!==t.url?t.title:o.title||t.title,siteName:t.siteName||o.siteName,publishedAt:null!=(r=t.publishedAt)?r:o.publishedAt,snippet:t.snippet||o.snippet,siteIcon:t.siteIcon||o.siteIcon})}return n})(r,e),l=i.length?`<div class="answer">${i.join("")}</div>`:"",c=Boolean(r.answer||"response"===(null==a?void 0:a.presentation)),d=s.length>0?`<details class="sources"><summary>${B(s,4)}<span>${y(t.labels.sourceCount(s.length))}</span></summary><div class="source-panel">${S(s)}</div></details>`:"",u=c?`<button type="button" class="copy-btn copy-answer" data-copy-answer aria-label="${y(t.labels.copyAnswer)}" title="${y(t.labels.copyAnswer)}"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="5.2" y="5.2" width="8.3" height="8.3" rx="1.6" stroke="currentColor" stroke-width="1.3"/><path d="M10.8 5.2V4c0-.9-.7-1.6-1.6-1.6H4c-.9 0-1.6.7-1.6 1.6v5.2c0 .9.7 1.6 1.6 1.6h1.2" stroke="currentColor" stroke-width="1.3"/></svg></button>`:"";return`<div class="msg assistant">${o}${l}${d||u?`<div class="answer-footer">${d}${u}</div>`:""}</div>`},G=String.raw`
*{box-sizing:border-box}
:root{
  color-scheme:light dark;
  --bg:#ffffff;
  --text:#1f1f21;
  --text-2:#62646a;
  --muted:#8b8d94;
  --border:#e8e9ed;
  --user-bg:#eff4ff;
  --chip-bg:#eef2f8;
  --pill-bg:#f1f2f5;
  --panel-bg:#ffffff;
  --hover-bg:rgba(0,0,0,.05);
  --code-bg:#f7f8fa;
  --code-banner:#eef0f4;
  --inline-code-bg:#eff1f5;
  --table-head:#f4f5f7;
  --table-stripe:#fafbfc;
  --cite-bg:#eef0f4;
  --cite-text:#666b75;
  --cite-hover:#e3e6ec;
  --link:#3b82f6;
  --process-icon:#4d6bfe;
  --quote-bar:#d9dce3;
  --danger:#c2410c;
  --check:#16a34a;
  --tok-comment:#6e7781;--tok-punct:#24292f;--tok-tag:#0550ae;--tok-num:#0550ae;--tok-str:#0a3069;--tok-fn:#8250df;--tok-kw:#cf222e;--tok-var:#953800;--tok-builtin:#0550ae;
  --scroll-thumb:#c4c7ce;
  --scroll-thumb-hover:#a8acb5;
}
@media (prefers-color-scheme: dark){
  :root{
    --bg:#151517;
    --text:#f2f2f3;
    --text-2:#a6a8ae;
    --muted:#7f8188;
    --border:#2b2b2e;
    --user-bg:#2c2c2e;
    --chip-bg:#28292c;
    --pill-bg:#26272a;
    --panel-bg:#1d1e20;
    --hover-bg:rgba(255,255,255,.06);
    --code-bg:#1c1d1f;
    --code-banner:#252629;
    --inline-code-bg:#2a2b2e;
    --table-head:#202124;
    --table-stripe:#1a1b1d;
    --cite-bg:#2a2b2e;
    --cite-text:#a4a6ad;
    --cite-hover:#3a3b3f;
    --link:#6b9cff;
    --process-icon:#5b8cff;
    --quote-bar:#3a3b3f;
    --danger:#f87171;
    --check:#4ade80;
    --tok-comment:#8da1b9;--tok-punct:#e3eaf2;--tok-tag:#66cccc;--tok-num:#e6d37a;--tok-str:#91d076;--tok-fn:#c699e3;--tok-kw:#e9ae7e;--tok-var:#6cb8e6;--tok-builtin:#f4adf4;
    --scroll-thumb:#3c3d42;
    --scroll-thumb-hover:#55575e;
  }
}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;font-size:16px;line-height:1.6;-webkit-font-smoothing:antialiased}
/* 细滚动条：桌面 6px、手机 4px，轨道透明；避免默认 WebView 的宽灰轨道 */
::-webkit-scrollbar{width:6px;height:6px}
::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}
::-webkit-scrollbar-thumb{background:var(--scroll-thumb);border-radius:999px}
::-webkit-scrollbar-thumb:hover{background:var(--scroll-thumb-hover)}
@supports not selector(::-webkit-scrollbar) {
  html{scrollbar-width:thin;scrollbar-color:var(--scroll-thumb) transparent}
}
[hidden]{display:none!important}
.share-shell{min-height:100vh;background:var(--bg)}
.share-header{max-width:800px;margin:0 auto;padding:22px 24px 6px;font-size:15px;font-weight:500;line-height:22px;color:var(--text)}
.share-main{max-width:800px;margin:0 auto;padding:0 24px 36px}
.share-notice{display:flex;align-items:center;justify-content:center;gap:6px;margin:8px 0 26px;color:var(--muted);font-size:12.5px;line-height:18px;text-align:center}
.share-notice svg{flex-shrink:0}
.messages{display:flex;flex-direction:column}
.msg.user{display:flex;justify-content:flex-end;margin:8px 0 28px}
.user-bubble{max-width:82%;padding:12px 18px;border-radius:20px;background:var(--user-bg);color:var(--text);font-size:16px;line-height:1.7;overflow-wrap:anywhere}
.user-text{white-space:pre-wrap;word-break:break-word}
.user-attachments{display:flex;flex-direction:column;gap:8px;margin-bottom:8px}
.user-attachments:last-child{margin-bottom:0}
.attach-images{display:flex;flex-wrap:wrap;gap:8px}
.attach-files{display:flex;flex-wrap:wrap;gap:6px}
.attach-img{display:block;max-width:220px;max-height:220px;border-radius:12px;object-fit:cover;background:var(--chip-bg)}
.file-chip{display:inline-flex;align-items:center;gap:6px;max-width:100%;padding:5px 10px;border-radius:10px;background:var(--chip-bg);color:var(--text-2);font-size:13px;line-height:18px}
.file-chip svg{flex-shrink:0}
.file-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.file-size{flex-shrink:0;color:var(--muted);font-size:11px}
.msg.assistant{margin:0 0 34px}
.process{margin:0 0 14px}
.process>summary{display:inline-flex;align-items:center;gap:7px;padding:2px 0;list-style:none;cursor:pointer;color:var(--text-2);font-size:14px;line-height:22px;user-select:none}
.process>summary::-webkit-details-marker{display:none}
.process-icon{display:inline-flex;color:var(--process-icon)}
.process-chevron{display:inline-flex;color:var(--muted);transition:transform .16s ease}
.process[open]>summary .process-chevron{transform:rotate(180deg)}
.process-body{margin:10px 0 0;padding:0 0 0 24px;color:var(--text-2)}
.thinking-markdown{font-size:14px;line-height:1.75;color:var(--text-2)}
.thinking-markdown .ds-markdown{font-size:14px;line-height:1.75;color:var(--text-2)}
.thinking-markdown .ds-markdown p.ds-markdown-paragraph{margin:0 0 8px}
.thinking-markdown .ds-markdown ul,.thinking-markdown .ds-markdown ol{margin:0 0 8px}
.thinking-markdown .ds-markdown h1,.thinking-markdown .ds-markdown h2,.thinking-markdown .ds-markdown h3,.thinking-markdown .ds-markdown h4{font-size:14px;margin:10px 0 6px}
.tool-row{margin:8px 0;color:var(--text-2);font-size:14px;line-height:22px}
.tool-row>summary{display:inline-flex;align-items:center;flex-wrap:wrap;gap:7px;list-style:none;cursor:pointer;user-select:none}
.tool-row>summary::-webkit-details-marker{display:none}
.tool-row>summary .process-chevron,.tool-row>summary:after{content:"";display:none}
.tool-icon{display:inline-flex;flex-shrink:0;color:var(--text-2)}
.tool-hint{color:var(--muted);font-size:12px}
.tool-source-panel{margin:8px 0 6px 22px!important;padding:0!important;border:none!important;background:transparent!important;box-shadow:none!important;max-height:240px}
.preamble{margin:12px 0}
.answer{margin-top:16px}
.reply-notice{display:flex;align-items:flex-start;gap:7px;margin:12px 0;color:var(--danger);font-size:14px;line-height:22px;white-space:pre-wrap}
.reply-notice svg{flex-shrink:0;margin-top:3px}
.answer-footer{display:flex;flex-direction:column;align-items:flex-start;gap:10px;margin-top:18px}
.sources{position:relative}
.sources>summary{display:inline-flex;align-items:center;gap:7px;padding:5px 12px 5px 8px;border-radius:999px;background:var(--pill-bg);color:var(--text-2);font-size:13px;line-height:20px;list-style:none;cursor:pointer;user-select:none}
.sources>summary::-webkit-details-marker{display:none}
.sources>summary .site-dot{width:17px;height:17px;border-color:var(--pill-bg)}
.site-stack{display:inline-flex;align-items:center;margin-left:2px}
.site-dot{display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;width:18px;height:18px;margin-left:-4px;border:1.5px solid var(--bg);border-radius:50%;color:#fff;font-size:9px;font-weight:600;line-height:1;text-transform:uppercase}
.site-dot:first-child{margin-left:0}
.source-panel{width:min(380px,calc(100vw - 48px));max-height:330px;overflow:auto;padding:8px;border:1px solid var(--border);border-radius:14px;background:var(--panel-bg);box-shadow:0 12px 36px rgba(0,0,0,.22)}
.sources>.source-panel{position:absolute;left:0;top:calc(100% + 8px);z-index:20}
.source-item{display:flex;align-items:flex-start;gap:9px;padding:8px;border-radius:10px;color:inherit;text-decoration:none}
.source-item:hover{background:var(--hover-bg)}
.source-avatar{display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;width:22px;height:22px;margin-top:1px;border-radius:50%;color:#fff;font-size:11px;font-weight:600}
.source-body{display:flex;flex-direction:column;min-width:0;gap:1px}
.source-site{color:var(--muted);font-size:12px;line-height:17px}
.source-title{display:-webkit-box;overflow:hidden;color:var(--text);font-size:13px;line-height:19px;-webkit-box-orient:vertical;-webkit-line-clamp:2}
.source-snippet{display:-webkit-box;overflow:hidden;margin-top:2px;color:var(--text-2);font-size:12px;line-height:18px;-webkit-box-orient:vertical;-webkit-line-clamp:2}
.copy-btn{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;padding:0;border:none;border-radius:8px;background:transparent;color:var(--muted);cursor:pointer}
.copy-btn:hover{background:var(--hover-bg);color:var(--text)}
.copy-btn.copied svg{display:none}
.copy-btn.copied::after{content:"✓";color:var(--check);font-size:14px;line-height:1}
.share-footer{margin-top:44px;padding:14px 0 24px;border-top:1px solid var(--border);color:var(--muted);font-size:12px;line-height:18px;text-align:center}
.ds-markdown{color:var(--text);font-size:16px;line-height:1.75;overflow-wrap:break-word;word-break:break-word}
.ds-markdown>*:first-child{margin-top:0}
.ds-markdown>*:last-child{margin-bottom:0}
.ds-markdown p.ds-markdown-paragraph{margin:0 0 14px}
.ds-markdown h1,.ds-markdown h2,.ds-markdown h3,.ds-markdown h4,.ds-markdown h5,.ds-markdown h6{margin:22px 0 10px;font-weight:600;line-height:1.4}
.ds-markdown h1{font-size:1.45em}.ds-markdown h2{font-size:1.3em}.ds-markdown h3{font-size:1.15em}.ds-markdown h4{font-size:1.05em}.ds-markdown h5,.ds-markdown h6{font-size:1em}
.ds-markdown ul,.ds-markdown ol{margin:0 0 14px;padding-left:1.5em}
.ds-markdown li{margin:4px 0}
.ds-markdown li>ul,.ds-markdown li>ol{margin:4px 0 0}
.ds-markdown strong{font-weight:600}
.ds-markdown em{font-style:italic}
.ds-markdown a{color:var(--link);text-decoration:none}
.ds-markdown a:hover{text-decoration:underline}
.ds-markdown blockquote{margin:12px 0;padding:4px 0 4px 14px;border-left:3px solid var(--quote-bar);color:var(--text-2)}
.ds-markdown hr{margin:20px 0;border:0;border-top:1px solid var(--border)}
.ds-markdown code{padding:2px 5px;border-radius:5px;background:var(--inline-code-bg);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;font-size:.88em}
.ds-markdown pre code{padding:0;border-radius:0;background:transparent;font-size:13px;line-height:1.65}
.markdown-table-wrapper{margin:14px 0;overflow-x:auto}
.ds-markdown table{min-width:60%;border-collapse:collapse;font-size:14px;line-height:1.6}
.ds-markdown th,.ds-markdown td{padding:8px 12px;border:1px solid var(--border);text-align:left;vertical-align:top}
.ds-markdown th{background:var(--table-head);font-weight:600}
.ds-markdown tbody tr:nth-child(even) td{background:var(--table-stripe)}
.ds-markdown img{max-width:100%}
.ds-markdown-task-checkbox{color:var(--text-2)}
.md-code-block{margin:14px 0;overflow:hidden;border:1px solid var(--border);border-radius:12px;background:var(--code-bg)}
.md-code-block-banner{display:flex;align-items:center;justify-content:space-between;padding:6px 10px 6px 14px;background:var(--code-banner);color:var(--text-2);font-size:12px;line-height:20px}
.code-lang{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}
.copy-code{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border:none;border-radius:7px;background:transparent;color:var(--text-2);font:inherit;font-size:12px;cursor:pointer}
.copy-code:hover{background:var(--hover-bg);color:var(--text)}
.copy-code.copied{color:var(--check)}
.md-code-block>pre{margin:0;padding:12px 14px;overflow-x:auto;background:transparent}
.md-code-block>pre code{display:block;padding:0;background:none;white-space:pre}
.mermaid-diagram{padding:16px;overflow-x:auto;text-align:center}
.mermaid-diagram svg{max-width:100%;height:auto}
.mermaid-dark{display:none}
.mermaid-always{display:block}
@media (prefers-color-scheme: light){.mermaid-dark{display:none}.mermaid-light{display:block}}
@media (prefers-color-scheme: dark){.mermaid-dark{display:block}.mermaid-light{display:none}}
.ds-markdown-cite{display:inline-flex;align-items:center;justify-content:center;min-width:16px;height:16px;padding:0 4px;margin:0 2px;border-radius:5px;background:var(--cite-bg);color:var(--cite-text);font:500 10px/16px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;vertical-align:2px;text-decoration:none}
.ds-markdown a.ds-markdown-cite{color:var(--cite-text);text-decoration:none}
.ds-markdown-cite:hover,.ds-markdown a.ds-markdown-cite:hover{background:var(--cite-hover);color:var(--text);text-decoration:none}
.ds-markdown-math-fallback{padding:0;background:transparent}
.ds-markdown .katex-display{overflow-x:auto;overflow-y:hidden;margin:14px 0;padding:4px 0}
.token.comment,.token.prolog,.token.doctype,.token.cdata{color:var(--tok-comment)}
.token.punctuation{color:var(--tok-punct)}
.token.tag,.token.delimiter.important,.token.selector .parent,.token.tag .token.punctuation{color:var(--tok-tag)}
.token.attr-name,.token.boolean,.token.number,.token.constant,.token.selector .token.attribute{color:var(--tok-num)}
.token.class-name,.token.key,.token.parameter,.token.property,.token.property-access,.token.variable{color:var(--tok-var)}
.token.attr-value,.token.inserted,.token.color,.token.selector .token.value,.token.string,.token.string .token.url-link{color:var(--tok-str)}
.token.builtin,.token.keyword-array,.token.package,.token.regex{color:var(--tok-builtin)}
.token.function,.token.selector .token.class,.token.selector .token.id{color:var(--tok-fn)}
.token.atrule .token.rule,.token.combinator,.token.keyword,.token.operator,.token.pseudo-class,.token.pseudo-element,.token.selector,.token.unit{color:var(--tok-kw)}
.token.deleted,.token.important{color:var(--danger)}
.token.important,.token.keyword-this,.token.this,.token.bold{font-weight:600}
.token.italic{font-style:italic}
@media (max-width:640px){
  ::-webkit-scrollbar{width:4px;height:4px}
  .share-header{padding:18px 16px 4px;font-size:14px}
  .share-main{padding:0 16px 28px}
  .share-notice{margin:6px 0 20px;font-size:12px}
  .user-bubble{max-width:90%;padding:10px 14px;font-size:15px}
  .ds-markdown{font-size:15px}
  .msg.assistant{margin-bottom:28px}
  .sources>.source-panel{left:auto;right:0}
}
`,Y=String.raw`(function(){
  var doc=document;
  function copyText(text){
    if(navigator.clipboard&&window.isSecureContext){return navigator.clipboard.writeText(text).then(function(){return true},function(){return legacyCopy(text)})}
    return Promise.resolve(legacyCopy(text))
  }
  function legacyCopy(text){
    try{
      var ta=doc.createElement('textarea');ta.value=text;ta.setAttribute('readonly','');
      ta.style.position='fixed';ta.style.top='-1000px';ta.style.opacity='0';
      doc.body.appendChild(ta);ta.select();var ok=doc.execCommand('copy');ta.remove();return ok
    }catch(e){return false}
  }
  doc.addEventListener('click',function(event){
    var target=event.target instanceof Element?event.target:null;
    if(!target)return;
    var openSources=doc.querySelector('.sources[open]');
    if(openSources&&!openSources.contains(target)){openSources.removeAttribute('open')}
    var codeBtn=target.closest('[data-copy-code]');
    if(codeBtn){
      var block=codeBtn.closest('.md-code-block');
      var code=block?(block.querySelector('.mermaid-source')||block.querySelector('pre code')):null;
      if(code){
        copyText(code.textContent||'').then(function(ok){
          if(!ok)return;
          var label=codeBtn.querySelector('span');
          if(label){
            if(!codeBtn.getAttribute('data-label'))codeBtn.setAttribute('data-label',label.textContent||'');
            label.textContent=codeBtn.getAttribute('data-copied-label')||label.textContent;
            codeBtn.classList.add('copied');
            setTimeout(function(){label.textContent=codeBtn.getAttribute('data-label')||label.textContent;codeBtn.classList.remove('copied')},1500)
          }
        })
      }
      return
    }
    var answerBtn=target.closest('[data-copy-answer]');
    if(answerBtn){
      var msg=answerBtn.closest('.msg.assistant');
      var answer=msg?msg.querySelector('.answer'):null;
      if(answer){
        copyText(answer.innerText||answer.textContent||'').then(function(ok){
          if(!ok)return;
          answerBtn.classList.add('copied');
          setTimeout(function(){answerBtn.classList.remove('copied')},1500)
        })
      }
    }
  })
})()`,Q=e=>{const t=(e||"").replace(/[\\/:*?"<>|\r\n\t]+/g," ").replace(/\s+/g," ").trim().slice(0,48)||"对话分享",r=(0,o.Y)(new Date)||"";return`DeepSeek-${t}${r?`-${r}`:""}.html`};r.d(t,["exportSessionShareFile",0,async(e,t)=>{const a=await(async(e,t={})=>{var a,n;const o=null!=(a=t.locale)?a:"zh-CN",i=(e=>e.toLowerCase().startsWith("zh")?{sharedTitle:"来自分享的对话",notice:"该对话来自分享，由 AI 生成，请仔细甄别。",disclaimer:"内容由 AI 生成，请仔细甄别",thought:"已思考",thoughtDuration:e=>`已思考（用时 ${e} 秒）`,thoughtProcess:"思考与搜索过程",searchCount:e=>`搜索到 ${e} 个网页`,openCount:e=>`打开 ${e} 个网页`,readLinkCount:e=>`阅读 ${e} 个链接`,findCount:e=>`在页面中查找 ${e} 个关键词`,sourceCount:e=>`${e} 个网页`,copy:"复制",copied:"已复制",copyAnswer:"复制回答",pageTitle:"来自分享的对话 - DeepSeek"}:{sharedTitle:"Shared conversation",notice:"This conversation was shared and is AI-generated. Please verify important information.",disclaimer:"Content is AI-generated. Please verify important information.",thought:"Thought",thoughtDuration:e=>`Thought for ${e} second${1===e?"":"s"}`,thoughtProcess:"Thinking and search",searchCount:e=>`Searched ${e} web page${1===e?"":"s"}`,openCount:e=>`Opened ${e} web page${1===e?"":"s"}`,readLinkCount:e=>`Read ${e} link${1===e?"":"s"}`,findCount:e=>`Searched ${e} keyword${1===e?"":"s"} in page`,sourceCount:e=>`${e} web page${1===e?"":"s"}`,copy:"Copy",copied:"Copied",copyAnswer:"Copy answer",pageTitle:"Shared conversation - DeepSeek"})(o),s={locale:o,labels:i,diagrams:new Map,diagramsEnabled:!1!==t.diagrams,usedKatex:!1},l=null!=(n=t.loadFile)?n:async e=>(await Promise.resolve().then(()=>r(9289))).loadFile(e),c=(0,d.R9)(e),p=[];for(const e of c)if("user"===e.role){const t=await Z(e,l);t&&p.push(t)}else{const t=await K(e,s);t&&p.push(t)}let h="";if(s.usedKatex)try{h=(await r.e(1074).then(()=>r(1074))).KATEX_CSS}catch(e){h=""}return((e,t,r,a)=>`<!doctype html>\n<html lang="${a.toLowerCase().startsWith("zh")?"zh-CN":"en"}">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<meta name="color-scheme" content="light dark">\n<meta name="referrer" content="no-referrer">\n<title>${y(t.pageTitle)}</title>\n<style>${G}${r}</style>\n</head>\n<body>\n<div class="share-shell">\n<header class="share-header">${y(t.sharedTitle)}</header>\n<main class="share-main">\n<div class="share-notice"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6.4" stroke="currentColor" stroke-width="1.2"/><path d="M8 7.2v3.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="8" cy="5.2" r=".8" fill="currentColor"/></svg><span>${y(t.notice)}</span></div>\n<div class="messages">\n${e}\n</div>\n<footer class="share-footer">${y(t.disclaimer)}</footer>\n</main>\n</div>\n<script>${Y}<\/script>\n</body>\n</html>\n`)(p.join("\n"),i,h,o)})(e,{locale:t});return{name:Q(e.title),blob:new Blob([a],{type:"text/html;charset=utf-8"})}}])}}]);