"""Toolbar, compact Desktop layouts and the mobile rehearsal fixture."""
from firefox_forms import Fixture, ROOT
from .common import CONTACT, IDENTITY, MAIL, open_panel, send_keys


def toolbar(f):
    d=f.d
    f.open(IDENTITY + CONTACT + """
        <label>Local reference<input id=ref></label>
        <section><h2>Guest 3</h2><label>City<input id=theirs></label></section>
        <label>Family name<input id=family value=Manual></label>
        <script>
          const audit=[];
          document.addEventListener('input',event=>{
            audit.push([event.target.id,event.target.value]);
            document.body.dataset.audit=JSON.stringify(audit);
          },true);
        </script>""")
    initial = f.controls()
    panel,act=open_panel(f)
    status = act('fill')
    assert '可配對 3 / 6 欄' in status, status
    state = d.js("""
        const panel="""+panel+""", doc=panel.documentElement;
        const omissions = panel.getElementById('unfilled');
        if (!omissions.open) omissions.querySelector('summary').click();
        return [doc.clientWidth, doc.scrollWidth, panel.getElementById('unfilled-list').innerText,
          [...panel.querySelectorAll('#rows label')].map(label=>[label.innerText,label.querySelector('input').checked])];
    """)
    width, content, reasons, rows = state
    assert width>0 and width>=content, state
    assert all(text in reasons for text in ('Guest 3','人物歸屬不明','Local reference','無法判定','已有內容')), reasons
    assert [text.split(' → ')[-1] for text,checked in rows if checked] == ['Robin',MAIL,'Delft'], rows
    status=act('apply')
    assert '已填寫 3 欄' in status and '另有 3 欄' in status, status
    status=act('undo')
    assert '已復原 3 欄' in status, status
    final=f.controls()
    assert final == dict(initial,g=['',2],mail=['',2],town=['',2]),final
    events=d.js("return JSON.parse(document.body.dataset.audit)")
    assert events == [['g','Robin'],['mail',MAIL],['town','Delft'],['town',''],['mail',''],['g','']], events
    print('PASS Firefox toolbar popup', width, 'px, 3 written, 3 explained, 3 restored')


def set_zoom(f, factor):
    f.d.switch(f.popup)
    result=f.d.call('WebDriver:ExecuteAsyncScript', script="""
        const [url, factor, done] = arguments;
        Promise.all([browser.tabs.getCurrent(),browser.tabs.query({currentWindow:true})])
          .then(async ([popup,tabs])=>{
            const page=tabs.find(t=>t.url===url);
            await browser.tabs.setZoom(page.id,factor);
            await browser.tabs.setZoom(popup.id,factor);
            done(true);
          }).catch(e=>done(e.message));
    """, args=[f.url,factor], sandbox=None,newSandbox=True)['value']
    assert result is True,result


def mobile(f):
    d=f.d
    f.server.html=(ROOT/'fixtures/mobile/index.html').read_text()
    d.switch(f.page)
    d.navigate(f.url)
    initial=f.controls()
    set_zoom(f,2)
    observations=[]
    def layout(label):
        size=d.js("""
           const doc=document.documentElement;
           return [innerWidth, doc.clientWidth, doc.scrollWidth];
        """)
        observations.append((label,*size))

    for width in (360,320,280):
        d.call('WebDriver:SetWindowRect',width=width*2,height=860)
        d.switch(f.page)
        d.until(f"Math.abs(innerWidth-{width})<=1")
        d.js("document.querySelector('details').open=true")
        layout('form')
        rows=f.preview()
        assert len(rows)==5 and all(selected for _,selected in rows),rows
        d.until(f"Math.abs(innerWidth-{width})<=1")
        d.js("for (const id of ['corrections','unfilled']) document.getElementById(id).open=true")
        reasons=d.js("return document.getElementById('unfilled-list').innerText")
        assert all(s in reasons for s in ('無可用資料','無法判定','已有內容','人物歸屬不明')),reasons
        layout('review')
        heights=d.js("""
            return [...document.querySelectorAll('#apply,#undo,#cancel,#rows label')].map(
              node=>node.getBoundingClientRect().height);
        """)
        assert len(heights)==8 and min(heights)>=44,heights
        assert f.controls()==initial

    def verify(phase):
        d.switch(f.page)
        result=d.js("""
            document.getElementById('verify-'+arguments[0]).click();
            const output=document.getElementById('result');
            return [output.dataset.state, output.textContent];
        """,phase)
        assert result[0]=='pass',result
        print('PASS',result[1])
    report=f.perform('apply')
    assert '已填寫 5 欄' in report,report
    layout('result')
    verify('fill')
    send_keys(d,'#town','\ue003'*5)
    assert d.js("return document.getElementById('town').value===''")
    report=f.perform('undo')
    assert '已復原 4 欄' in report and '城市' in report and '手動' in report,report
    layout('undo')
    verify('undo')
    print('Widths (CSS px) viewport/client/scroll', observations)
    overflow=[row for row in observations if row[3]>row[2]+1]
    assert not overflow,overflow
    print('PASS narrow Desktop layouts, no Android claim')


class MobileFixture(Fixture):
    def send_header(self, key, value):
        if key=='Content-Security-Policy':
            value+="; style-src 'unsafe-inline'"
        super().send_header(key,value)


def undo_history(f):
    """A fresh preview intentionally discards history. Explain this before it happens."""
    f.open(IDENTITY+CONTACT)
    initial=f.controls()
    report=f.perform('undo')
    assert '沒有可復原' in report,report
    assert f.controls()==initial
    assert len(f.preview())==3
    assert '已填寫 3 欄' in f.perform('apply')
    helptext=f.d.js("""
        const btn=document.getElementById('undo');
        const hint=document.getElementById(btn.getAttribute('aria-describedby'));
        return hint?.innerText ?? '';
    """)
    assert '重新預覽' in helptext and '兩分鐘' in helptext,helptext
    filled=f.controls()
    assert filled=={'g':['Robin',1],'mail':[MAIL,1],'town':['Delft',1]}
    assert not f.preview()
    assert '已有內容' in f.d.js("return document.getElementById('unfilled-list').innerText")
    assert f.controls()==filled
    f.perform('cancel')
    report=f.perform('undo')
    assert '沒有可復原' in report and '重新預覽' in report,report
    assert f.controls()==filled
    print('PASS no undo before fill or after repeat preview, no stale write')


def expiry(f):
    """Use actual elapsed time, without faking or shrinking production timers."""
    f.open(IDENTITY)
    assert len(f.preview())==1
    assert '已填寫 1 欄' in f.perform('apply')
    assert f.controls()=={'g':['Robin',1]}
    f.d.channel.settimeout(145)
    f.d.call('WebDriver:SetTimeouts',script=135000)
    print('Waiting for normal two-minute undo expiry',flush=True)
    f.d.call('WebDriver:ExecuteAsyncScript',script='setTimeout(arguments[0],121000)',
             args=[],sandbox=None,newSandbox=True)
    report=f.perform('undo')
    assert '沒有可復原' in report and '兩分鐘' in report,report
    assert f.controls()=={'g':['Robin',1]}
    print('PASS no undo or input after actual two-minute expiry')


def mobile_flow(f):
    """Two real scan cycles on a small Desktop viewport. The fixture checks all events too."""
    d=f.d
    f.server.html=(ROOT/'fixtures/mobile/outreach.html').read_text()
    d.switch(f.page)
    d.navigate(f.url)
    set_zoom(f,2)
    d.call('WebDriver:SetWindowRect',width=640,height=760)
    d.switch(f.page)
    d.until("Math.abs(innerWidth-320)<=1")

    def layout(selector):
        metrics=d.js("""
            const doc=document.documentElement;
            const targets=[...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length);
            return [innerWidth,innerHeight,doc.clientWidth,doc.scrollWidth,
              Math.min(...targets.map(n=>n.getBoundingClientRect().height)),targets.length];
        """,selector)
        width,height,available,needed,shortest,count=metrics
        assert abs(width-320)<=1 and height<=380 and needed<=available+1,metrics
        assert count>=2 and shortest>=44,metrics
        return width,height

    def check(expected):
        d.switch(f.page)
        result=d.js("""
            const btn=document.getElementById('check');
            if(!btn.getClientRects().length)throw Error('button hidden');
            btn.click();
            const output=document.querySelector('#result');
            return [output.dataset.state,output.textContent];
        """)
        assert result[0]=='pass' and expected in result[1],result
        print('PASS',result[1])

    def review(items,omissions):
        before=f.controls()
        rows=f.preview()
        assert [label.split(' → ')[-1] for label,checked in rows if checked]==items,rows
        assert len(rows)==len(items)
        reasons=d.js("""
            const box=document.querySelector('#unfilled');
            if(!box.open)box.querySelector('summary').click();
            return [...box.querySelectorAll('li')].map(n=>n.innerText);
        """)
        assert len(reasons)==3 and all(any(label in t for t in reasons) for label in omissions),reasons
        layout('#apply,#cancel,#rows label')
        assert f.controls()==before
        return f.perform('apply')

    d.js("document.querySelector('details').open=true")
    viewport=layout('input,select,button')
    d.js("document.getElementById('check').click()")
    assert d.js("return document.getElementById('result').dataset.state==='fail'")
    assert len(f.controls())==7
    report=review(['Robin','Example',MAIL,'Delft'],['School name','Email subject','Pet details'])
    assert '已填寫 4 欄' in report,report
    check('四欄正確')
    assert len(f.controls())==7
    send_keys(d,'#g','\ue003'*5)
    report=f.perform('undo')
    assert '已復原 3 欄' in report and '手動' in report,report
    check('保留手動清空')
    d.js("document.getElementById('next').click()")
    assert len(f.controls())==12
    layout('input,select,button')
    report=review(['0200000000','Delft'],['Phone model','已有內容','Guest 2'])
    assert '已填寫 2 欄' in report,report
    check('兩欄正確')
    assert '已復原 2 欄' in f.perform('undo')
    check('兩步都通過')
    print('PASS Desktop',viewport,'two previews, delayed choice, manual clear, explicit next, no extra writes')
