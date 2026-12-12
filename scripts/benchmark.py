"""Offline Firefox replay. Download the pinned public corpus once with --fetch.
Never contacts the original sites. Browser RPC is simulated, the two bundles are real.
"""
import argparse
import collections
import concurrent.futures
import hashlib
import json
from pathlib import Path
import time
import urllib.request
from playwright.sync_api import sync_playwright

REV = 'd32f60cb277e6d020aa0985699459b1d647478b5'
BASE = f'https://raw.githubusercontent.com/chromium/chromium/{REV}/components/test/data/autofill/heuristics/'
ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT/'dist-firefox-offline'
DATA = ROOT/'tests'/'corpus.json'
VALUES = dict(given_name='Jane', family_name='Doe', full_name='Jane Doe', middle_name='Lee',
              city='Atlanta', country='United States', prefecture='Georgia', postal_code='30303',
              email='jane@example.test', address='12 Example Road', building='Unit 6', company='Example Co',
              phone='4045550123', phone_area='404', phone_prefix='555', phone_suffix='0123')
LABELS = dict(NAME_FIRST='given_name', NAME_LAST='family_name', NAME_FULL='full_name',
              NAME_MIDDLE='middle_name', ADDRESS_HOME_CITY='city', ADDRESS_HOME_COUNTRY='country',
              ADDRESS_HOME_STATE='prefecture', ADDRESS_HOME_ZIP='postal_code', EMAIL_ADDRESS='email',
              ADDRESS_HOME_LINE1='address', ADDRESS_HOME_LINE2='building', COMPANY_NAME='company',
              PHONE_HOME_CITY_AND_NUMBER='phone', PHONE_HOME_WHOLE_NUMBER='phone',
              PHONE_HOME_CITY_CODE_WITH_TRUNK_PREFIX='phone_area', PHONE_HOME_NUMBER_PREFIX='phone_prefix',
              PHONE_HOME_NUMBER_SUFFIX='phone_suffix')

def corpus(cache, download):
    files = json.loads(DATA.read_text())
    def ensure(entry):
        path, sha = entry
        f = cache/path
        if download and not f.exists():
            f.parent.mkdir(parents=True, exist_ok=True)
            for n in range(3):
                try:
                    with urllib.request.urlopen(BASE+path, timeout=25) as response:
                        blob = response.read()
                    if hashlib.sha256(blob).hexdigest() != sha:
                        raise ValueError('Incorrect checksum '+path)
                    f.write_bytes(blob)
                    break
                except OSError:
                    if n == 2:
                        raise
                    time.sleep(1+n)
        if hashlib.sha256(f.read_bytes()).hexdigest() != sha:
            raise ValueError('Incorrect checksum '+path)
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        list(pool.map(ensure,files.items()))
    return [cache/name for name in files if name.startswith('input/')]

def bootstrap(page, values, fast=True):
    page.evaluate("""async ({bg,cs,values,fast})=>{
        const storage={};
        let listener,content;
        const shim={
          runtime:{getURL:()=> 'moz-extension://offline/',onMessage:{addListener:f=>listener=f}},
          tabs:{query:async()=>[{id:1}],sendMessage:async(_,m)=>content(m)},
          storage:{local:{get:async k=>({[k]:storage[k]}),set:async v=>Object.assign(storage,v)}}
        };
        const disabled=()=>{throw Error('Network is disabled')};
        new Function('browser','fetch',bg)(shim,disabled);
        // Archived pages have no scripts. Advance only the content readback delay.
        new Function('browser','fetch','setTimeout',cs)({runtime:{onMessage:{addListener:f=>content=f}}},disabled,fast?fn=>queueMicrotask(fn):window.setTimeout.bind(window));
        window.rpc=async request=>{
          const r=await listener(request,{url:'moz-extension://offline/popup/index.html'});
          if(!r.ok)throw Error(r.error);return r.data;
        };
        await rpc({type:'createVault',password:'fictional-only'});
        await rpc({type:'saveProfile',profile:{id:'fake',name:'sample',fields:
          Object.entries(values).map(([key,value])=>({key,value,label:key,type:'text'}))}});
    }""",dict(bg=(DIST/'background.js').read_text(),cs=(DIST/'content.js').read_text(),values=values,fast=fast))

def mount(page, html):
    # Parse into an inert template; strip executable content and URLs before inserting.
    page.evaluate("""html=>{
      const template=document.createElement('template');
      template.innerHTML=html;
      const root=template.content;
      root.querySelectorAll('script,link,style,base,meta,iframe,object,embed,svg,math,audio,video,template').forEach(n=>n.remove());
      for(const n of root.querySelectorAll('*')) for(const a of [...n.attributes]){
        if(/^on|^(src|srcset|href|data|action|formaction|background|ping|poster)$/i.test(a.name)) n.removeAttribute(a.name);
      }
      document.body.replaceChildren(root);
    }""",html)

def replay(page, html):
    mount(page,html)
    return page.evaluate("""async ()=>{
      const nodes=[...document.querySelectorAll('input,select,textarea')];
      const records=nodes.map(el=>({name:el.name||el.id,id:el.id,kind:el.type,old:el.value,
        visible:!el.matches(':disabled,[readonly],[type=hidden]') && el.getClientRects().length>0 &&
        getComputedStyle(el).visibility==='visible'}));
      let plan;
      try{ plan=await window.rpc({type:'preview'}); }
      catch(e){ if(!String(e).includes('沒有可安全填寫'))throw e; }
      if(plan?.rows.length)await window.rpc({type:'apply',token:plan.token,ids:plan.rows.map(r=>r.fieldId)});
      return records.map((r,i)=>({...r,now:nodes[i].value,
        text:nodes[i].selectedOptions?.[0]?.label || ''}));
    }""")

def score(path, records, gold):
    # Only pair by control name/id when the golden labels agree on its type.
    labels = collections.defaultdict(set)
    for line in gold.splitlines():
        parts = [v.strip() for v in line.split('|')]
        if len(parts)>=2 and parts[1]:
            labels[parts[1]].add(parts[0])
    stats = collections.Counter()
    failures = []
    for r in records:
        types = labels.get(r['name']) or labels.get(r['id']) or set()
        changed = r['now']!=r['old']
        tag = next(iter(types)) if len(types)==1 else None
        key = LABELS.get(tag)
        if changed and (r['old'] or not r['visible'] or r['kind']=='password' or
                        any(t.startswith(('CREDIT_CARD','ONE_TIME_CODE')) for t in types)):
            stats['protected_writes']+=1
            failures.append([r['name'],tag,'protected'])
        elif key and r['visible'] and not r['old']:
            stats['targets']+=1
            wanted={VALUES[key].lower()}
            if key=='country': wanted.update(['us','usa','united states of america'])
            if key=='prefecture': wanted.add('ga')
            if changed and wanted.intersection([r['now'].lower(),r['text'].lower()]):
                stats['correct']+=1
            else:
                reason='wrong' if changed else 'miss'
                stats[reason]+=1
                failures.append([r['name'],tag,reason,r['now']])
        elif changed:
            stats['ungraded_writes']+=1
            failures.append([r['name'],tag,'ungraded'])
    stats['complete']=int(stats['targets']>0 and not failures)
    return {'sample':path.stem,**stats,'issues':failures}

def check_changes(page):
    """Run the full delay on the local Japanese fixture and adversarial variants."""
    sample = (ROOT/'fixtures/japanese-form.html').read_text()
    mount(page,sample)
    stats = page.evaluate("""async ()=>{
      const form=document.querySelector('form');
      const add=(attrs)=>{
        const el=document.createElement('input');
        Object.assign(el,attrs);
        form.appendChild(el);
        return el;
      };
      let submits=0;
      form.addEventListener('submit', e=>{ e.preventDefault(); submits++; });
      const invisible=add({name:'email',hidden:true});
      const disabled=add({name:'email',disabled:true});
      const existing=add({name:'email',value:'existing'});
      const moved=add({name:'email'});
      const hiddenLater=add({name:'email'});
      const rejected=add({name:'email'});
      rejected.addEventListener('input',()=>setTimeout(()=>rejected.value='',100));
      const p=await window.rpc({type:'preview'});
      if([...form.elements].some(el=>el!==existing && el.value && el.type!=='checkbox'))
        throw Error('Preview changed the page');
      const name=form.elements.first_name;
      name.value='manual';
      const replacement=moved.cloneNode();
      moved.replaceWith(replacement);
      hiddenLater.hidden=true;
      const report=await window.rpc({type:'apply',token:p.token,ids:p.rows.map(row=>row.fieldId)});
      const state=[...form.elements].map(el=>el.type==='checkbox'?el.checked:el.value);
      if(report.applied!==7 || name.value!=='manual' || rejected.value || hiddenLater.value ||
         moved.value || replacement.value || invisible.value || disabled.value || existing.value!=='existing' ||
         form.elements.new_password.value || form.elements.confirm_password.value ||
         form.elements.newsletter.checked || submits) throw Error(JSON.stringify({report,state}));
      const family=form.elements.last_name;
      family.value='keep';
      const undo=await window.rpc({type:'undo'});
      if(undo.applied!==6 || family.value!=='keep' || name.value!=='manual' || form.elements.postal.value)
        throw Error('Incorrect Undo');
      return {verified:report.applied,restored:undo.applied,submits};
    }""")
    return stats



def check_popup(page):
    """Use packaged markup and JavaScript against a controlled extension RPC."""
    mount(page,(DIST/'popup'/'index.html').read_text())
    return page.evaluate("""async script=>{
      const calls=[];
      const shim={runtime:{sendMessage:async request=>{
        calls.push(request);
        const data={
          status:{exists:true,unlocked:true,profiles:[{id:'abc',name:'Example',fieldCount:3}],activeProfileId:'abc',providerConfigured:true},
          preview:{origin:'https://example.test',token:'one-use',analyzed:3,rows:[
            {fieldId:'a',label:'姓',value:'山田'},
            {fieldId:'b',label:'Overwrite',value:'original',occupied:true},
            {fieldId:'c',label:'<img src=x>',value:'suggestion',assisted:true}]},
          apply:{applied:1,skipped:0,details:[]}
        };
        return {ok:true,data:data[request.type]};
      }}};
      new Function('browser',script)(shim);
      const tick=()=>new Promise(resolve=>setTimeout(resolve,10));
      await tick();
      const el=id=>document.getElementById(id);
      el('fill').click(); await tick();
      if(el('review').hidden || el('rows').querySelector('img') || calls[1].cloud ||
         el('rows').querySelectorAll('input:checked').length!==1) throw Error('Unexpected preview');
      el('apply').click(); await tick();
      if(calls[2].type!=='apply' || calls[2].ids.join()!=='a' || !el('review').hidden)
        throw Error('Unexpected approved fields');
      return true;
    }""",(DIST/'popup'/'main.js').read_text())


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--cache',type=Path,required=True)
    parser.add_argument('--fetch',action='store_true')
    parser.add_argument('--report',type=Path,required=True)
    parser.add_argument('--browser',choices=['firefox','chromium'],default='firefox')
    args=parser.parse_args()
    paths=corpus(args.cache,args.fetch)
    with sync_playwright() as p:
        browser=getattr(p,args.browser).launch(**({'executable_path':'/usr/bin/chromium'} if args.browser=='chromium' else {}))
        context=browser.new_context(service_workers='block')
        context.route('**/*',lambda route:route.fulfill(content_type='text/html',body='<!DOCTYPE html><body>',
            headers={'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"})
            if route.request.url=='https://example.test/' else route.abort())
        page=context.new_page()
        page.goto('https://example.test/')
        context.set_offline(True)
        bootstrap(page,VALUES)
        totals=collections.Counter()
        results=[]
        for path in paths:
            records=replay(page,path.read_text(errors='replace'))
            gold=(args.cache/'output'/(path.stem+'.out')).read_text(errors='replace')
            result=score(path,records,gold)
            results.append(result)
            totals.update({k:v for k,v in result.items() if isinstance(v,int)})
            if len(results)%25==0: print(len(results),totals,flush=True)
        bootstrap(page,dict(family_name='山田',given_name='花子',family_name_kana='やまだ',
                            given_name_kana='ハナコ',email='sample@example.test',postal_code='150-0002',
                            prefecture='東京都',address='架空町1-2-3',password='do-not-fill'),fast=False)
        safety=check_changes(page)
        safety['popup']=check_popup(page)
        report=dict(safety=safety,browser=args.browser,version=browser.version,revision=REV,totals=totals,results=results)
        args.report.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
        print(len(paths),totals)
        browser.close()
        if totals['protected_writes']: raise SystemExit(1)
if __name__=='__main__':
    main()
