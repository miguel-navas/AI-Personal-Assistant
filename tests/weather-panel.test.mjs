import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

test('inline weather aligns the temperature with the clock and advances the marker', async () => {
  const source=readFileSync(new URL('../weather-panel.js',import.meta.url),'utf8');
  class Item {
    constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.textContent='';}
    append(...nodes){this.children.push(...nodes);}
    replaceChildren(...nodes){this.children=nodes;}
    setAttribute(k,v){this.attrs[k]=String(v);}
    replaceWith(node){this.replacement=node;}
    before(node){this.preceding=node;}
    addEventListener(){}
  }
  const anchor=new Item('anchor'), clock=new Item('time'), callbacks=new Map();
  const document={querySelector:query=>query.includes('.clock')?clock:anchor,createElement:tag=>new Item(tag),
    createElementNS:(_,tag)=>new Item(tag),addEventListener(){}};
  let instant='2026-12-04T22:58:00Z';
  const TestDate=class extends Date{constructor(...args){super(...(args.length?args:[instant]));}};
  const hourly=Array.from({length:24},(_,h)=>({time:'2026-12-04T'+String(h).padStart(2,'0')+':00',temperatureC:15+h/2}));
  const forecast={city:'Santo André',current:{temperatureC:24.5,condition:'Nublado',windKmh:9},rainMm:1,
    sunrise:'2026-12-04T05:10', sunset:'2026-12-04T18:40',hourly};
  vm.runInNewContext(source,{document,location:{protocol:'http:',hostname:'127.0.0.1'},Date:TestDate,Intl,AbortSignal,
    fetch:async()=>({ok:true,json:async()=>({state:'ready',forecast})}),irisCalendar:{seasonName:()=> 'Primavera'},
    window:{setInterval:(cb,n)=>callbacks.set(n,cb)}});
  await new Promise(resolve=>setImmediate(resolve));
  const nodes=anchor.replacement.children[1].children;
  assert.equal(nodes[1].children.length,5);
  assert.equal(nodes[1].children.at(-1).children[1].textContent,'Primavera');
  assert.equal(clock.preceding.children[0],clock);
  assert.equal(clock.preceding.children[1].textContent,'24,5°C');
  assert.equal(nodes[2].tag,'figure');
  const [,svg,summary]=nodes[2].children;
  assert.match(summary.textContent,/19:00.*24,5/);
  const [,dot,label]=svg.children.at(-1).children;
  const oldX=dot.attrs.cx;
  assert.match(label.textContent,/24,5/);
  instant='2026-12-04T23:01:00Z';
  callbacks.get(30000)();
  assert.match(summary.textContent,/20:00.*25/);
  assert.match(label.textContent,/25/);
  assert.notEqual(dot.attrs.cx,oldX);
});
