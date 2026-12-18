"""Remembered site rules and HTTPS step sessions."""
from firefox_forms import HOST
from .common import CONTACT, IDENTITY, MAIL, open_panel, send_keys


def local_tls(server, temp, siblings=()):
    """Trust a per-run CA only in our scratch profile. Scope the leaf to loopback."""
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from datetime import datetime, timedelta, timezone
    from ipaddress import ip_address
    import ssl

    now = datetime.now(timezone.utc)
    private = ec.generate_private_key(ec.SECP256R1())
    signer = ec.generate_private_key(ec.SECP256R1())
    name = lambda cn: x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, cn)])
    root = name('P004 disposable local test')
    def cert(subject, key, ca):
        builder = (x509.CertificateBuilder().issuer_name(root).subject_name(subject)
                   .public_key(key.public_key()).serial_number(x509.random_serial_number())
                   .not_valid_before(now - timedelta(minutes=5)).not_valid_after(now + timedelta(hours=1))
                   .add_extension(x509.BasicConstraints(ca=ca, path_length=0 if ca else None), critical=True))
        if not ca:
            builder = builder.add_extension(x509.SubjectAlternativeName([x509.IPAddress(ip_address(HOST))]), False)
        return builder.sign(signer, hashes.SHA256()).public_bytes(serialization.Encoding.PEM)

    ca = temp / 'ca.pem'
    ca.write_bytes(cert(root, signer, True))
    leaf = temp / 'loopback.pem'
    leaf.write_bytes(cert(name(HOST), private, False) + private.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(leaf)
    leaf.unlink()
    for local in (server,*siblings):
        local.socket = context.wrap_socket(local.socket, server_side=True)
    return ca


def remember(f, html, count):
    f.open(html)
    initial = f.controls()
    assert len(f.preview()) == count
    f.d.js("""
        const section=document.getElementById('corrections');
        section.querySelector('summary').click();
        document.getElementById('copy-matches').click();
        document.getElementById('save-mappings').click();
    """)
    f.d.until("document.getElementById('message').textContent.includes('已儲存')")
    assert f.controls() == initial
    print('PASS remembered', count, 'fields without writing')


def start(f):
    f.activate()
    # Refresh the popup for the current page while the test form stays active.
    f.d.js("document.getElementById('profiles').dispatchEvent(new Event('change'))")
    # The quick panel may still be visible from a previous session.
    f.d.until("document.getElementById('message').textContent==='可以開始填寫表單。' "
              "&& !document.getElementById('quick').hidden")
    assert f.d.js("return document.getElementById('quick-site').textContent")==f.url.rstrip('/')
    f.d.js("document.getElementById('start-steps').click()")
    f.d.until("!document.getElementById('step-controls').hidden")
    f.d.switch(f.page)
    f.d.until("document.getElementById('g').value==='Robin'")


def settle(f):
    # Allow the production readback (650 ms) to finish before pressing undo.
    f.d.call('WebDriver:ExecuteAsyncScript', script='setTimeout(arguments[0], 900)',
             args=[], sandbox=None, newSandbox=True)


def steps(f):
    remember(f, IDENTITY + CONTACT, 3)
    f.open(IDENTITY + CONTACT.replace('id=stage', 'id=stage hidden') + """
      <button type=button id=next>Show contacts</button>
      <script>
        document.getElementById('next').onclick=()=>document.getElementById('stage').hidden=false;
        document.getElementById('mail').oninput=e=>{
            if(!e.isTrusted || e.target.value) return;
            const node=e.target.cloneNode();
            node.name=node.id='regenerated';
            e.target.replaceWith(node);
        };
      </script>""")
    start(f)
    f.d.js("document.getElementById('next').click()")
    send_keys(f.d, '#mail', 'x\ue003')
    f.d.until("document.getElementById('town').value==='Delft'")
    settle(f)
    current = f.controls()
    assert current == {'g':['Robin',1], 'regenerated':['',2], 'town':['Delft',1]}, current
    report = f.perform('undo')
    assert '已復原 2 欄' in report, report
    assert f.controls() == {'g':['',2], 'regenerated':['',2], 'town':['',2]}
    print('PASS edited then remounted before next capture, other fields restored')


def labels(f):
    remember(f, IDENTITY + CONTACT, 3)
    f.open(IDENTITY + """
        <input type=email id=mail name=mail autocomplete=email aria-label="Draft">
        <span id=title>Later</span><input id=town name=town autocomplete=address-level2 aria-labelledby=title>
        <button type=button id=one>Contact</button>
        <button type=button id=two>Location</button>
        <script>
        document.getElementById('one').onclick=()=>document.getElementById('mail').setAttribute('aria-label','Email');
        document.getElementById('two').onclick=()=>document.getElementById('title').firstChild.data='City';
        </script>""")
    start(f)
    settle(f)
    initial = {'g':['Robin',1], 'mail':['',0], 'town':['',0]}
    assert f.controls() == initial
    f.d.js("document.getElementById('one').click()")
    settle(f)
    contact = f.controls()
    f.d.js("document.getElementById('two').click()")
    settle(f)
    location = f.controls()
    print('Observed label changes', contact, location)
    assert contact == dict(initial, mail=[MAIL,1])
    assert location == dict(contact, town=['Delft',1])
    settle(f)
    report = f.perform('undo')
    assert '已復原 3 欄' in report, report
    assert f.controls() == {k:['',2] for k in location}
    print('PASS ARIA change and existing text node update, 3 restored')

    f.open(IDENTITY + CONTACT.replace('id=stage', 'id=stage hidden'))
    start(f)
    settle(f)
    f.perform('stop-steps')
    f.d.until("document.getElementById('message').textContent==='已停止接續填寫。'")
    f.d.switch(f.page)
    f.d.js("document.getElementById('stage').hidden=false")
    settle(f)
    assert f.controls() == initial
    assert '已復原 1 欄' in f.perform('undo')
    assert f.controls() == dict(initial, g=['',2])
    print('PASS stop and late reveal, only initial field restored')


def duplicate(f):
    f.open(IDENTITY+CONTACT)
    initial=f.controls()
    assert len(f.preview())==3
    f.d.js("""
        const section=document.getElementById('corrections');
        section.querySelector('summary').click();
        document.getElementById('copy-matches').click();
        const mail=section.querySelector('select[data-local="email"]');
        mail.value='-';
        mail.dispatchEvent(new Event('change',{bubbles:true}));
        document.getElementById('save-mappings').click();
    """)
    f.d.until("document.getElementById('message').textContent.includes('已儲存 3 項')")
    assert f.controls()==initial
    assert len(f.preview())==2
    assert '已記住略過' in f.d.js("return document.getElementById('unfilled-list').textContent")

    # A page migration creates visually identical fields with distinct ids.
    # Neither a remembered match nor an explicit skip permits a local fallback.
    f.open(IDENTITY+CONTACT+"""
        <label>Email<input id=mail2 name=mail2 type=email autocomplete=email></label>
        <label>Given name<input id=second name=second autocomplete=given-name></label>""")
    blank=f.controls()
    rows=f.preview()
    reasons=f.d.js("return [...document.querySelectorAll('#unfilled-list li')].map(li=>li.textContent)")
    choices=f.d.js("return document.querySelectorAll('#mappings select').length")
    assert f.controls()==blank
    report=f.perform('apply')
    current=f.controls()
    assert current==dict(blank,town=['Delft',1]),(report,rows,reasons,current)
    assert len(rows)==choices==1 and len(reasons)==4, (rows,choices,reasons)
    assert all('多個欄位' in line for line in reasons),reasons
    assert '已復原 1 欄' in f.perform('undo')
    assert f.controls()==dict(blank,town=['',2])
    print('PASS duplicated skip and positive rule blocked, unique remembered city restored')
    f.open(IDENTITY+CONTACT)
    assert len(f.preview())==2
    assert '已記住略過' in f.d.js("return document.getElementById('unfilled-list').textContent")
    assert '已填寫 2 欄' in f.perform('apply')
    assert f.controls()==dict(initial, g=['Robin',1],town=['Delft',1])
    assert '已復原 2 欄' in f.perform('undo')
    assert f.controls()==dict(initial,g=['',2],town=['',2])
    print('PASS returning to unique controls retains the original mappings')


def panel_steps(f):
    d=f.d
    remember(f, IDENTITY+CONTACT, 3)
    for stop in (True,False):
        f.open(IDENTITY+CONTACT.replace('id=stage','id=stage hidden')+"""
            <script>
            let begun=false;
            document.addEventListener('visibilitychange',()=>{
                if(begun && document.hidden) document.body.dataset.left='yes';
            });
            document.getElementById('g').oninput=e=>{
                if(!e.target.value)return;
                begun=true;
                setTimeout(()=>{
                    document.getElementById('stage').hidden=false;
                    document.body.dataset.shown='yes';
                },3000);
            };
            </script>""")
        panel,act=open_panel(f)
        assert d.js("return "+panel+".getElementById('quick-site').innerText")==f.url.rstrip('/')
        act('start-steps')
        d.until(panel+".getElementById('step-progress').innerText.includes('已填 1 欄')")
        if stop:
            act('stop-steps')
            d.until(panel+".getElementById('message').innerText.includes('已停止接續')")
            # Keep the panel open through reveal, debounce and verification.
            d.call('WebDriver:ExecuteAsyncScript',script='setTimeout(arguments[0],4300)',
                   args=[],sandbox=None,newSandbox=True)
        else:
            d.until(panel+".getElementById('step-progress').innerText.includes('已填 3 欄')")
        restored=1 if stop else 3
        status=act('undo')
        assert f'已復原 {restored} 欄' in status,status
        # Marionette can keep the menu open across a tab switch in headless
        # Firefox. Close the finished panel before opening the next one.
        d.js(panel+".defaultView.close()")
        d.until("!"+panel)
        writes=0 if stop else 2
        final=f.controls()
        assert final=={'g':['',2],'mail':['',writes],'town':['',writes]},final
        assert d.js("return document.body.dataset.shown==='yes' && !document.body.dataset.left")
        print('PASS uninterrupted toolbar session, stop',stop,'restored',restored)

    f.open(IDENTITY+CONTACT+'<label>Phone<input type=tel id=unmapped></label>')
    panel,act=open_panel(f)
    status=act('quick-fill')
    assert '已填寫 3 欄' in status,status
    status=act('undo')
    assert '已復原 3 欄' in status,status
    final=f.controls()
    assert final=={'g':['',2],'mail':['',2],'town':['',2],'unmapped':['',0]},final
    print('PASS quick-fill leaves new unmapped control alone')


def rescan(f):
    """Typing and clearing in a reviewed page survives new preview IDs."""
    f.open(IDENTITY+CONTACT)
    assert len(f.preview())==3
    d=f.d
    d.switch(f.page)
    send_keys(d,'#town','x\ue003')
    edited=f.controls()
    assert edited['town']==['',2]
    for _ in range(2):
        rows=f.preview()
        assert [s.split(' → ')[-1] for s,checked in rows if checked]==['Robin',MAIL],rows
        note=d.js("return document.querySelector('#unfilled-list').textContent")
        assert 'City' in note and '手動清空' in note,note
        assert f.controls()==edited
    assert '已填寫 2 欄' in f.perform('apply')
    assert f.controls()==dict(edited,g=['Robin',1],mail=[MAIL,1])
    assert '已復原 2 欄' in f.perform('undo')
    restored=dict(edited,g=['',2],mail=['',2])
    assert f.controls()==restored
    print('PASS repeated preview IDs preserve a trusted manual clear')

    # A new explicit per-field approval can still refill the blank control.
    d.switch(f.popup)
    d.js("document.getElementById('overwrite').click()")
    rows=f.preview()
    assert len(rows)==3 and not rows[2][1] and '手動清空' in rows[2][0],rows
    d.js("for(const check of document.querySelectorAll('#rows input'))check.click()")
    assert '已填寫 1 欄' in f.perform('apply')
    assert f.controls()==dict(restored,town=['Delft',3])
    assert '已復原 1 欄' in f.perform('undo')
    assert f.controls()==dict(restored,town=['',4])
    print('PASS explicit unchecked refill only after individual approval')
    d.switch(f.popup)
    d.js("document.getElementById('overwrite').click()")
    f.open(IDENTITY+CONTACT)
    assert len(f.preview())==3
    assert all(checked for _,checked in f.preview())
    print('PASS navigation starts a fresh review')


def rescan_remount(f):
    html=IDENTITY+CONTACT+"""
      <script>
      document.getElementById('mail').addEventListener('input',e=>{
        if(!e.isTrusted || e.target.value)return;
        const replacement=e.target.cloneNode();
        replacement.name=replacement.id='regenerated';
        e.target.replaceWith(replacement);
      });
      </script>"""
    f.open(html)
    assert len(f.preview())==3
    f.d.switch(f.page)
    send_keys(f.d,'#mail','x\ue003')
    initial=f.controls()
    assert initial['regenerated']==['',2]
    rows=f.preview()
    assert [s.split(' → ')[-1] for s,checked in rows if checked]==['Robin','Delft'],rows
    assert '手動清空' in f.d.js("return document.querySelector('#unfilled-list').textContent")
    assert f.controls()==initial
    assert '已填寫 2 欄' in f.perform('apply')
    assert f.controls()==dict(initial,g=['Robin',1],town=['Delft',1])
    assert '已復原 2 欄' in f.perform('undo')
    assert f.controls()==dict(initial,g=['',2],town=['',2])
    print('PASS cleared then replaced email stays blank on a new preview')


def cleared_shortcuts(f):
    remember(f,IDENTITY+CONTACT,3)
    f.d.switch(f.page)
    send_keys(f.d,'#town','x\ue003')
    initial=f.controls()
    f.activate()
    f.d.js("document.getElementById('profiles').dispatchEvent(new Event('change'))")
    f.d.until("document.getElementById('message').textContent==='可以開始填寫表單。' "
              "&& !document.getElementById('quick').hidden")
    report=f.perform('quick-fill')
    filled=f.controls()
    assert filled==dict(initial,g=['Robin',1],mail=[MAIL,1]),(report,filled)
    assert '已填寫 2 欄' in report
    assert '已復原 2 欄' in f.perform('undo')
    assert f.controls()==dict(initial,g=['',2],mail=['',2])
    print('PASS one-click remembered rules respect manual clear')

    start(f)
    settle(f)
    f.perform('stop-steps')
    current=f.controls()
    assert current==dict(initial,g=['Robin',3],mail=[MAIL,3]),current
    assert '已復原 2 欄' in f.perform('undo')
    assert f.controls()==dict(initial,g=['',4],mail=['',4])
    print('PASS step mode respects the same prior manual clear')


def rescan_gap(f):
    """A closed section vanishes for a complete review before returning."""
    f.open(IDENTITY+CONTACT)
    assert len(f.preview())==3
    d=f.d
    d.switch(f.page)
    send_keys(d,'#mail','x\ue003')
    original=f.controls()
    assert original['mail']==['',2]
    d.js("document.getElementById('mail').parentElement.hidden=true")
    assert len(f.preview())==2
    assert f.controls()==original
    d.js("""
        const mail=document.getElementById('mail');
        const replacement=mail.cloneNode();
        replacement.name=replacement.id='regenerated';
        mail.replaceWith(replacement);
        replacement.parentElement.hidden=false;
        document.querySelector('form').insertAdjacentHTML('beforeend',
          '<fieldset><legend>Your details</legend><label>Email<input type=email autocomplete=email id=other></label></fieldset>');
    """)
    before=f.controls()
    rows=f.preview()
    assert [s.split(' → ')[-1] for s,c in rows if c]==['Robin','Delft',MAIL],rows
    notes=d.js("return document.querySelector('#unfilled-list').textContent")
    assert '手動清空' in notes and 'Email' in notes,notes
    assert f.controls()==before
    report=f.perform('apply')
    assert '已填寫 3 欄' in report,report
    assert f.controls()==dict(before,g=['Robin',1],town=['Delft',1],other=[MAIL,1])
    assert '已復原 3 欄' in f.perform('undo')
    assert f.controls()==dict(before,g=['',2],town=['',2],other=['',2])
    print('PASS hidden through an intermediate preview, regenerated blank respected, distinct section unaffected')


def mapping_boundaries(a, b):
    """Same labels and IDs; keep saved selections scoped to origin and Profile."""
    form=IDENTITY+CONTACT

    def select_profile(f, name, remembered):
        f.activate()
        f.d.js("""
          const profile=document.querySelector('#profiles');
          const option=[...profile.options].find(o=>o.textContent.startsWith(arguments[0]));
          if(!option) throw new Error('missing synthetic profile');
          profile.value=option.value;
          profile.dispatchEvent(new Event('change'));
        """, name)
        f.d.until("document.querySelector('#message').textContent==='可以開始填寫表單。'")
        assert f.d.js("return !document.querySelector('#quick').hidden")==remembered, (name, f.url)

    a.open(form)
    select_profile(a,'Synthetic',False)
    remember(a,form,3)
    select_profile(a,'Synthetic',True)
    first=a.controls()
    b.open(form)
    second=b.controls()
    select_profile(b,'Synthetic',False)
    b.preview()
    assert b.d.js("return document.querySelector('#quick').hidden")
    assert b.controls()==second==first
    assert '已填寫 3 欄' in b.perform('apply')
    assert b.controls()==dict(second,g=['Robin',1],mail=[MAIL,1],town=['Delft',1])
    assert '已復原 3 欄' in b.perform('undo')
    assert b.controls()==dict(second,g=['',2],mail=['',2],town=['',2])
    print('PASS identical controls on a distinct HTTPS port cannot use remembered shortcuts',flush=True)

    a.open(form)
    select_profile(a,'Second',False)
    a.preview()
    assert a.d.js("return document.querySelector('#quick').hidden")
    assert a.controls()==first
    assert '已填寫 3 欄' in a.perform('apply')
    assert a.controls()==dict(first,g=['Casey',1],mail=['casey@example.invalid',1],town=['Ghent',1])
    assert '已復原 3 欄' in a.perform('undo')
    assert a.controls()==dict(first,g=['',2],mail=['',2],town=['',2])
    print('PASS second Profile on same origin cannot use first Profile rules',flush=True)

    a.open(form)
    select_profile(a,'Synthetic',True)
    assert '已填寫 3 欄' in a.perform('quick-fill')
    assert a.controls()==dict(first,g=['Robin',1],mail=[MAIL,1],town=['Delft',1])
    assert '已復原 3 欄' in a.perform('undo')
    assert a.controls()==dict(first,g=['',2],mail=['',2],town=['',2])
    print('PASS first Profile with original origin keeps remembered shortcuts',flush=True)


def remembered_field_limits(f):
    """Previously remembered fields are not entitled to writes after input state changes."""
    form = IDENTITY + CONTACT
    remember(f, form, 3)
    variant = form.replace('type=email id=mail', 'type=email readonly id=mail').replace(
        'id=town name=town', 'id=town name=town disabled')
    f.open(variant)
    start(f)
    settle(f)
    assert f.controls() == {'g':['Robin',1], 'mail':['',0], 'town':['',0]}, f.controls()
    assert '已復原 1 欄' in f.perform('undo')
    assert f.controls() == {'g':['',2], 'mail':['',0], 'town':['',0]}, f.controls()
    print('PASS saved rules cannot write readonly and disabled targets; eligible peer restored', flush=True)

    f.open(form)
    start(f)
    settle(f)
    assert f.controls() == {'g':['Robin',1], 'mail':[MAIL,1], 'town':['Delft',1]}, f.controls()
    assert '已復原 3 欄' in f.perform('undo')
    assert f.controls() == {'g':['',2], 'mail':['',2], 'town':['',2]}, f.controls()
    print('PASS original writable controls remain eligible and reversible', flush=True)


def paused_correction(f):
    from firefox_forms import check
    d = f.d
    html = '<label>Email<input type=text id=mail autocomplete=email></label>'
    f.open(html)
    initial = f.controls()
    assert f.preview()[0][0].endswith('first@example.invalid')
    d.js("""
        const el = document.querySelector('#mappings select');
        el.value = 'work_email';
        el.dispatchEvent(new Event('change',{bubbles:true}));
        document.querySelector('#save-mappings').click();
    """)
    d.until("document.querySelector('#message').textContent.includes('已儲存')")
    assert f.controls() == initial
    for paused in (True, False):
        d.switch(f.popup)
        popup = d.js('return location.href')
        d.navigate(d.js('return location.origin') + '/' + d.manifest['options_ui']['page'])
        d.until("document.querySelector('#profile-name').value === 'Synthetic'")
        d.js("""
            const row = [...document.querySelectorAll('.field-row')].find(r =>
                r.querySelector('[data-field=key]').value === 'work_email');
            const box=row.querySelector('[data-field=disabled]');
            if(box.checked === arguments[0])throw Error('wrong initial pause state');
            if(row.hidden)document.querySelector('#show-paused').click();
            row.querySelector('details').open=true;
            box.click();
            document.querySelector('#save-profile').click();
        """, paused)
        d.until("document.querySelector('#message').textContent === '已完成'")
        d.navigate(popup)
        d.until("!document.querySelector('#ready').hidden")
        if paused:
            check(f, 'paused correction blocks fallback', html, {})
        else:
            check(f, 'resumed correction restores work email', html, {'mail':'second@example.invalid'})
