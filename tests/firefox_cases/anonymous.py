"""Installed Firefox extension with an in-memory model stub and blocked external traffic."""
from .common import MAIL


def install_stub(f):
    d = f.d
    d.switch(f.popup)
    popup = d.js("return location.href")
    d.navigate(d.js("return location.origin") + '/' + d.manifest['options_ui']['page'])
    d.until("!document.querySelector('#settings').hidden")
    d.js("""
        const el=id=>document.getElementById(id);
        el('account-id').value=el('api-token').value='offline-only';
        el('save-provider').click();
    """)
    d.until("document.querySelector('#provider-status').textContent==='已設定 Token'")
    d.navigate(popup)
    d.until("!document.querySelector('#cloud-label').hidden")
    d.js("""
        // No real account, secrets or web requests. Keep the handler alive on
        // the background page in this disposable test browser only.
        const bg=browser.extension.getBackgroundPage();
        bg.simulation={count:0,mode:'wrong',valid:true};
        bg.fetch=async(_, init)=>{
            const state=bg.simulation;
            state.count++;
            const body=JSON.parse(init.body);
            const hints=body.state.fields.map(f=>f.hints.join('+')).join('|');
            state.valid &&= hints==='first+name|last+name|contact+mail' &&
                Object.keys(body.questions).length===3 && init.redirect==='error' &&
                !/Robin|Delft|Example|invalid|local-only|Name \\(|Contact mail|Příjmení|Adı|127\\.0/.test(init.body);
            const keys=state.mode==='wrong'?['family name','given name','family name']:['given name','family name','email'];
            const confidence=state.mode==='low'?0.7999:state.mode==='right'?0.9:1;
            const answers={};
            for(const [i,key] of keys.entries()){
                const criteria=body.questions['f'+i].criteria;
                state.valid &&= Object.values(criteria).filter(k=>['given name','family name','email'].includes(k)).length===3 &&
                    Object.keys(criteria).length===4;
                const choice=Object.keys(criteria).find(id=>criteria[id]===key);
                answers['f'+i]={type:'choice',choice,confidence};
            }
            return new bg.Response(JSON.stringify({result:{answers,usage:{total_tokens:0}}}));
        };
    """)


def anonymous(f):
    install_stub(f)
    d = f.d

    def verify_calls(number):
        d.switch(f.popup)
        actual=d.js("const s=browser.extension.getBackgroundPage().simulation; return [s.count,s.valid]")
        assert actual == [number,True], actual

    def reasons():
        return d.js("return [...document.querySelectorAll('#unfilled-list li')].map(n=>n.textContent)")

    weak = """<label>Příjmení<input id=a required></label>
        <label>Adı<input id=b maxlength=20></label><label>Reference<input id=c></label>"""
    strong = """<label>Name (first)<input id=d required></label>
        <label>Name (last)<input id=e required></label><label>Contact mail<input id=f required></label>"""
    f.open(weak+strong)
    initial=f.controls()
    assert not f.preview()
    assert len(reasons()) == 6
    assert f.controls() == initial
    verify_calls(0)
    d.js("document.getElementById('cloud').click()")
    f.open(weak)
    assert not f.preview()
    assert len(reasons()) == 3 and all('匿名線索不足' in text for text in reasons()), reasons()
    assert f.controls() == {k:initial[k] for k in 'abc'}
    verify_calls(0)
    print('PASS local baseline and weak-only abstention, 0 model calls')

    # No label or profile value should leave an unassigned repeated group,
    # even if the pair would otherwise have distinguishable AI hints.
    f.open('<div>'+strong+'</div><div>'+strong.replace('id=', 'id=x')+'</div>')
    twins=f.controls()
    assert not f.preview()
    assert len(reasons())==6 and all('重複' in t for t in reasons()), reasons()
    assert f.controls()==twins
    verify_calls(0)
    print('PASS anonymous repeated cards, 0 model calls')

    f.open(weak+strong)
    for n,(mode,reason) in enumerate([('wrong','與欄位線索不符'),('low','未達信心門檻')],1):
        d.switch(f.popup)
        d.js("browser.extension.getBackgroundPage().simulation.mode=arguments[0]",mode)
        rows=f.preview()
        assert not rows,rows
        labels=reasons()
        assert len(labels)==6 and sum(reason in t for t in labels)==3,labels
        assert sum('匿名線索不足' in t for t in labels)==3
        assert f.controls()==initial
        verify_calls(n)
        print('PASS simulated',mode,'0 suggestions, 0 writes')

    d.js("browser.extension.getBackgroundPage().simulation.mode='right'")
    rows=f.preview()
    assert [(s.split(' → ')[-1],c) for s,c in rows]==[('Robin',False),('Example',False),(MAIL,False)],rows
    assert all('AI 建議' in s for s,_ in rows) and len(reasons())==3
    assert '請勾選' in f.perform('apply')
    assert f.controls()==initial
    verify_calls(3)
    d.js("const checks=document.querySelectorAll('#rows input');checks[0].click();checks[2].click()")
    report=f.perform('apply')
    assert '已填寫 2 欄' in report and '1 欄未勾選' in report,report
    assert f.controls()=={**initial,'d':['Robin',1],'f':[MAIL,1]}
    d.js("document.getElementById('d').value='Manual'")
    assert '已復原 1 欄' in f.perform('undo')
    assert f.controls()=={**initial,'d':['Manual',1],'f':['',2]}
    verify_calls(3)
    print('PASS simulated match, 3 unchecked, 2 approved, manual edit preserved, 1 undo, 0 extra')
