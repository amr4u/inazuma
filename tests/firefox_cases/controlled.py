"""Control replacement, readback and React state."""
from firefox_forms import ROOT
from .common import IDENTITY, CONTACT, MAIL, send_keys


def react_form(f, mode):
    """Serve pinned React UMD builds from a separate local test directory."""
    deps = ROOT / '.test-dist/react-fixture/node_modules'
    assets = ''.join('<script>' + (deps / pkg / 'umd' /
                     (pkg + '.production.min.js')).read_text() + '</script>'
                     for pkg in ('react', 'react-dom'))
    f.open(assets + '<div id="app" data-mode="' + mode + '"></div>' + """
      <script>
        const app = document.getElementById('app'), mode = app.dataset.mode;
        const h = React.createElement, log = [];
        document.addEventListener('input', e => {
          log.push([e.target.id, e.isTrusted]);
          app.dataset.events = JSON.stringify(log);
        }, true);
        function Registration(){
          const [data, update] = React.useState({first:'', mail:'', town:'', last:'Existing'});
          const [generation, setGeneration] = React.useState(0);
          const field = (id, label, type) => h('label', {key:id}, label,
            h('input', {key:generation, type, id, name:id, value:data[id],
              onChange:e=>{
                const value = e.target.value;
                if(mode === 'reject' && id === 'town') return;
                update(previous=>({...previous,[id]:value}));
                if(mode === 'keyed') setGeneration(n=>n+1);
              }
            }));
          return h('div', {'data-model':JSON.stringify(data), 'data-generation':generation},
            field('first','Given name','text'),field('mail','Email','email'),
            field('town','City','text'),field('last','Family name','text'));
        }
        ReactDOM.createRoot(app).render(h(Registration));
      </script>""")
    f.d.until("!!document.querySelector('#app [data-model]')")


def react_state(f):
    controls = {key:row[0] for key,row in f.controls().items()}
    model, events, generation = f.d.js("""
        const app = document.getElementById('app');
        const d = app.querySelector('[data-model]').dataset;
        return [JSON.parse(d.model), JSON.parse(app.dataset.events || "[]"), Number(d.generation)];
    """)
    assert controls == model, (controls, model)
    return model, events, generation


BLANK = dict(first='', mail='', town='', last='Existing')
FILLED = dict(BLANK, first='Robin', mail=MAIL, town='Delft')
WRITES = [['first',False], ['mail',False], ['town',False]]


def react_preview(f, mode):
    react_form(f, mode)
    rows = f.preview()
    assert len(rows)==3 and all(checked for _,checked in rows), rows
    assert react_state(f) == (BLANK, [], 0)
    return f.perform('apply')


def react(f):
    report = react_preview(f, 'keyed')
    state = react_state(f)
    assert '已填寫 3 欄' in report and state == (FILLED, WRITES, 3), (report, state)
    report = f.perform('undo')
    state = react_state(f)
    assert '已復原 3 欄' in report and state == (BLANK, WRITES + WRITES[::-1], 6), (report, state)
    print('PASS React keyed rerender, 3 applied and restored in DOM and state')

    report = react_preview(f, 'stable')
    assert '已填寫 3 欄' in report and react_state(f) == (FILLED, WRITES, 0)
    # Retype the same final text. String equality alone must not authorize undo.
    send_keys(f.d, '#first', 'x\ue003')
    edits = [['first',True], ['first',True]]
    assert react_state(f) == (FILLED, WRITES + edits, 0)
    report = f.perform('undo')
    state = react_state(f)
    assert '已復原 2 欄' in report and state == (dict(BLANK, first='Robin'),
        WRITES + edits + WRITES[:0:-1], 0), (report, state)
    print('PASS React stable edit preserved even when it equals the original suggestion')


def stale(f):
    # The last field is undone first. Its input handler may replace an earlier
    # control, but cannot rescue a stale approval or move it to another wrapper.
    for mode in ('before', 'moved', 'changed', 'duplicate', 'person'):
        f.open(IDENTITY + CONTACT)
        assert len(f.preview())==3
        assert '已填寫 3 欄' in f.perform('apply')
        f.controls()
        f.d.js("""
            const mode=arguments[0];
            const email=document.getElementById('mail');
            const redraw=()=>{
                const fresh=email.cloneNode(true);
                if(mode==='changed') fresh.name='renamed';
                if(mode==='moved'){
                    const span=document.createElement('span');
                    email.replaceWith(span); span.append(fresh);
                }else email.replaceWith(fresh);
                if(mode==='duplicate'){
                    const duplicate=fresh.cloneNode(true);
                    duplicate.id='twin';
                    fresh.after(duplicate);
                }
                if(mode==='person'){
                    const section=document.getElementById('stage');
                    section.setAttribute('role','group');
                    section.setAttribute('aria-label','Guest 4');
                }
            };
            if(mode==='before')redraw();
            else document.getElementById('town').oninput=redraw;
        """,mode)
        report=f.perform('undo')
        expected={'g':['',2], 'mail':[MAIL,1], 'town':['',2]}
        if mode=='duplicate':
            expected['twin']=[MAIL,1]
        current = f.controls()
        assert current == expected, (mode, report, current)
        count = 1 if mode=='person' else 2
        # A changed person invalidates the town readback as well.
        assert f'已復原 {count} 欄' in report, (mode, report)
        print('PASS no rollback transfer', mode)


def rejected(f):
    report = react_preview(f, 'reject')
    assert react_state(f) == (dict(FILLED, town=''), WRITES, 0)
    assert '已填寫 2 欄，略過 1 欄' in report and '重設' in report and 'City' in report, report
    assert 'Delft' not in report and MAIL not in report
    # A controlled field that rejected input must not enter undo history.
    send_keys(f.d, '#first', 'x')
    report=f.perform('undo')
    assert '已復原 1 欄' in report and '手動' in report and 'Given name' in report, report
    assert 'Robinx' not in report and 'Robin' not in report
    assert react_state(f) == (dict(BLANK, first='Robinx'), WRITES+[['first',True],['mail',False]], 0)
    print('PASS React refusal and manual change are explained per field')

    f.open(IDENTITY+CONTACT+"""
        <label>Family name<input id=last name=last></label>
        <script>
        document.addEventListener('input', e => {
          if(e.target.id==='g')return;
          e.target.value='';
        });
        </script>""")
    assert len(f.preview())==4
    report=f.perform('apply')
    assert '已填寫 1 欄，略過 3 欄' in report, report
    feedback = f.d.js("""
        const panel=document.getElementById('extra-outcomes');
        if(panel && panel.getClientRects().length && !panel.open) panel.querySelector('summary').click();
        return document.getElementById('message').innerText + (panel?.innerText || '');
    """)
    assert all(k in feedback for k in ('Email','City','Family name')), feedback
    assert feedback.count('重設') == 3 and MAIL not in feedback, feedback
    assert f.controls() == {'g':['Robin',1], 'mail':['',1], 'town':['',1], 'last':['',1]}
    assert '已復原 1 欄' in f.perform('undo')
    assert f.d.js("return !document.getElementById('extra-outcomes')?.getClientRects().length")
    assert f.controls() == {'g':['',2], 'mail':['',1], 'town':['',1], 'last':['',1]}
    print('PASS every rejected control named, stale results dismissed after undo')
