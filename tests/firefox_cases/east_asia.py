"""Fixed, synthetic Japanese and Taiwan form expectations."""
from firefox_forms import score


def taiwan_address(f):
    score(f, [
        ('tw-address-levels', '''
          <label>縣市<select id=county><option value="">請選擇</option><option>臺北市</option><option>新北市</option></select></label>
          <label>鄉鎮市區<select id=district><option value="">請選擇</option><option>大安區</option><option>大同區</option></select></label>
          <label>郵遞區號<input id=postal autocomplete=postal-code></label>
          <label>地址<input id=street autocomplete=address-line1></label>
          <label>手機<input id=mobile type=tel autocomplete=tel></label>
          <label>行政區代碼<input id=code></label>''',
         {'county':'臺北市','district':'大安區','postal':'106001','street':'測試路一段1號','mobile':'0912000000'}, {}),
        ('tw-district-existing', '<label>鄉鎮市區<input id=district value=大同區></label>', {}, {}),
        ('tw-district-not-contact', '<label>學區<input id=school></label><label>服務區域<input id=service></label>', {}, {}),
    ])


def japan_address(f):
    score(f, [
        ('ja-address-levels', '''
          <label>都道府県<select id=pref><option value="">選択</option><option>東京都</option><option>京都府</option></select></label>
          <label>市区町村<input id=city autocomplete=address-level2></label>
          <label>郵便番号<input id=postal autocomplete=postal-code></label>
          <label>住所<input id=street autocomplete=address-line1></label>
          <label>携帯電話<input id=mobile type=tel autocomplete=tel></label>''',
         {'pref':'東京都','city':'新宿区','postal':'160-0000','street':'試験町1丁目2番3号','mobile':'09000000000'}, {}),
        ('ja-existing-city', '<label>市区町村<input id=city value=杉並区></label>', {}, {}),
        ('ja-unrelated-location-code', '<label>学区コード<input id=school></label><label>営業区域<input id=service></label>', {}, {}),
    ])


def japan_postal(f):
    fields = '''
      <label>郵便番号（上３桁）<input id=head maxlength=3 inputmode=numeric></label>
      <label>郵便番号（下４桁）<input id=tail maxlength=4 inputmode=numeric></label>
      <label>受付番号<input id=reference maxlength=4></label>'''
    score(f, [
        ('jp-split-valid', fields, {'head':'160','tail':'0000'}, {}),
        ('jp-split-preserve-head', fields.replace('id=head', 'id=head value=160'), {'tail':'0000'}, {}),
    ])


def japan_postal_malformed(f):
    score(f, [
        ('jp-invalid-separator-layout', '''
          <label>郵便番号（上３桁）<input id=head maxlength=3></label>
          <label>郵便番号（下４桁）<input id=tail maxlength=4></label>''', {}, dict(reasons=('資料格式不符',))),
    ])


def tw_postal_fields():
    # Distinct parents: a form is allowed to place the two boxes apart.
    return '''<div><label>郵遞區號（前３碼）<input id=head maxlength=3 inputmode=numeric></label></div>
              <div><label>郵遞區號（後３碼）<input id=tail maxlength=3 inputmode=numeric></label></div>
              <div><label>活動編號<input id=event maxlength=3></label></div>'''


def taiwan_postal(f):
    fields = tw_postal_fields()
    score(f, [
        ('tw-split-separate-parents', fields, {'head':'106','tail':'001'}, {}),
        ('tw-split-preserve-head', fields.replace('id=head', 'id=head value=106'), {'tail':'001'}, {}),
        ('tw-split-reject-wrong-target-width', fields.replace('id=tail maxlength=3', 'id=tail maxlength=2'), {'head':'106'}, {}),
    ])
    # A contradictory site signal follows the existing explicit-review rule:
    # default apply cannot write the unchecked tail candidate.
    f.open(fields.replace('id=tail', 'id=tail autocomplete=email'))
    initial = f.controls()
    rows = f.preview()
    assert f.controls() == initial
    assert len(rows) == 2 and sorted(checked for _,checked in rows) == [False,True], rows
    assert [text.split(' → ')[-1] for text, checked in rows if not checked] == ['001'], rows
    assert '已填寫 1 欄' in f.perform('apply')
    assert f.controls() == {**initial,'head':['106',1]}
    assert '已復原 1 欄' in f.perform('undo')
    assert f.controls() == {**initial,'head':['',2]}
    print('PASS tw-split-contradictory-autocomplete 1 write, unchecked tail untouched', flush=True)


def taiwan_postal_prefix_only(f):
    score(f, [('tw-three-digit-profile-is-not-3plus3', tw_postal_fields(), {}, {})])


def taiwan_postal_malformed(f):
    score(f, [('tw-two-four-separator-is-not-3plus3', tw_postal_fields(), {}, {})])


def district_loading(f):
    """Changing county must not write an old district while its list declares loading."""
    for name, busy in [('marked-loading', True), ('unchanged-static', False)]:
        f.open('''
          <label>縣市<select id=county><option value="">請選擇</option><option>臺北市</option></select></label>
          <div id=region><label>鄉鎮市區<select id=district><option value="">請選擇</option>
          <option value=old-token>大安區</option></select></label></div>
          <label>活動代碼<input id=event></label>
          <script>
          window.districtInputs=[];
          district.addEventListener('input',()=> districtInputs.push(district.value));
          county.addEventListener('change',()=>{
            if (county.value && ''' + str(busy).lower() + ''') region.setAttribute('aria-busy','true');
          });
          </script>''')
        initial=f.controls()
        assert len(f.preview())==2 and f.controls()==initial, name
        report=f.perform('apply')
        seen=f.controls()
        actual=f.d.js('return districtInputs')
        assert seen['county']==['臺北市',1] and seen['event']==['',0], seen
        assert actual == ([] if busy else ['old-token']), (name,actual,seen)
        if busy:
            assert '選項仍在載入' in report, report
            # Explicitly deliver the finished options; a new user preview may now fill.
            f.d.js("""
                district.options[1].value='new-token';
                region.setAttribute('aria-busy','false');
            """)
            assert len(f.preview())==1
            f.perform('apply')
            assert f.controls()['district']==['new-token',1]
            assert f.d.js('return districtInputs')==['new-token']
            f.perform('undo')
            assert f.controls()['district']==['',2]
        else:
            f.perform('undo')
            assert f.controls() == {'county':['',2],'district':['',2],'event':['',0]}
        print('PASS tw-district-'+name, flush=True)


def district_components(f):
    """The same loading contract also applies to open and slotted fields."""
    markup = ('<label>鄉鎮市區<select id=district><option value="">請選擇</option>'
              '<option value=old-token>大安區</option></select></label>')
    import json
    failures = []
    for kind in ('host', 'slot'):
        f.open('''
          <label>縣市<select id=county><option value="">請選擇</option><option>臺北市</option></select></label>
          <div id=component></div><label>活動代碼<input id=event></label>
          <script>
          const host=document.getElementById('component');
          const root=host.attachShadow({mode:'open'});
          const fields=''' + json.dumps(markup, ensure_ascii=False) + ''';
          const useSlot=''' + str(kind == 'slot').lower() + ''';
          root.innerHTML=useSlot ? '<section><slot></slot></section>' : fields;
          if (useSlot) host.innerHTML=fields;
          window.districtNode=(useSlot?host:root).querySelector('select');
          window.busyNode=useSlot?root.querySelector('section'):host;
          window.districtWrites=[];
          districtNode.addEventListener('input',()=> districtWrites.push(districtNode.value));
          county.addEventListener('change',()=> {
            if (county.value) busyNode.setAttribute('aria-busy','true');
          });
          </script>''')
        initial = f.controls()
        assert len(f.preview()) == 2 and f.controls() == initial, kind
        report = f.perform('apply')
        state = f.controls()
        assert state['county']==['臺北市',1] and state['event']==['',0], (kind, state)
        writes = f.d.js('return districtWrites')
        if writes:
            print('FAIL tw-district-component-'+kind, writes, flush=True)
            failures.append(kind)
            continue
        assert '選項仍在載入' in report, report
        f.d.js("districtNode.options[1].value='new-token'; busyNode.setAttribute('aria-busy','false')")
        assert len(f.preview())==1
        f.perform('apply')
        assert f.controls()['event']==['',0]
        assert f.d.js("return [districtNode.value,districtWrites]")==['new-token',['new-token']]
        f.perform('undo')
        f.controls()  # also asserts no submit
        assert f.d.js("return [districtNode.value,districtWrites]")==['',['new-token','']]
        print('PASS tw-district-component-'+kind, flush=True)
    assert not failures, failures


def japan_phone_exact(f):
    template = r'''<fieldset><legend>固定電話</legend>
      <input id=area aria-label=市外局番 autocomplete=tel-area-code maxlength=3 pattern="[0-9]{A}">
      <input id=prefix aria-label=市内局番 autocomplete=tel-local-prefix maxlength=4 pattern="[0-9]{B}">
      <input id=suffix aria-label=加入者番号 autocomplete=tel-local-suffix maxlength=4 pattern="[0-9]{4}">
      </fieldset><label>受付番号<input id=reference maxlength=4></label>'''
    score(f, [
        ('jp-phone-incompatible', template.replace('{A}', '{3}').replace('{B}', '{4}'), {},
         dict(reasons=('市外局番', '市内局番', '加入者番号', '資料格式不符'))),
        ('jp-phone-exact', template.replace('{A}', '{2}').replace('{B}', '{4}'),
         {'area':'03','prefix':'1234','suffix':'5678'}, {}),
        ('jp-phone-max-only', template.replace(' pattern="[0-9]{A}"','').replace('{B}', '{4}'),
         {'area':'03','prefix':'1234','suffix':'5678'}, {}),
    ])


    phone = template.replace('{A}', '{2}').replace('{B}', '{4}')
    for scenario in ('stale', 'unchanged', 'unchecked', 'prefilled', 'earlier-write', 'same-group-write'):
        email = '<label>メール<input id=mail autocomplete=email></label>'
        markup = phone.replace('id=area', 'id=area value=03') if scenario == 'prefilled' else phone
        if scenario == 'earlier-write':
            f.open(email + markup + """<script>
                document.getElementById('mail').addEventListener('input',()=>{
                    document.getElementById('suffix').setAttribute('pattern','[0-9]{5}');
                });
                </script>""")
        elif scenario == 'same-group-write':
            f.open(markup + email + """<script>
                document.getElementById('area').addEventListener('input',()=>{
                    document.getElementById('suffix').setAttribute('pattern','[0-9]{5}');
                });
                </script>""")
        else:
            f.open(markup + email)
        initial = f.controls()
        rows = f.preview()
        assert len(rows) == (3 if scenario == 'prefilled' else 4) and all(checked for _, checked in rows), rows
        if scenario == 'unchecked':
            f.activate()
            f.d.js("""[...document.querySelectorAll('#rows label')]
                .find(n=>n.textContent.includes('加入者番号')).querySelector('input').click()""")
        if scenario in ('stale', 'unchecked'):
            f.d.switch(f.page)
            f.d.js("document.getElementById('suffix').setAttribute('pattern','[0-9]{5}')")
        expected = {'mail':['synthetic@example.invalid',1]}
        if scenario == 'unchanged':
            expected.update(area=['03',1], prefix=['1234',1], suffix=['5678',1])
        if scenario == 'unchecked':
            expected.update(area=['03',1], prefix=['1234',1])
        if scenario == 'prefilled':
            expected.update(prefix=['1234',1], suffix=['5678',1])
        if scenario == 'same-group-write':
            expected.update(area=['03',1])
        report = f.perform('apply')
        actual = f.controls()
        assert actual == {**initial, **expected}, (scenario, report, actual)
        if scenario in ('stale', 'earlier-write', 'same-group-write'):
            assert '分段欄位已變更' in report, report
        f.perform('undo')
        assert f.controls() == {**initial, **{key:['',2] for key in expected}}
        print(f'PASS jp-phone-preview-{scenario}: {len(expected)} writes and undo, no extra', flush=True)


def japan_missing_formats(f):
    score(f, [
        ('jp-missing-number-not-format-error', r'''
          <label>メールアドレス<input id=mail type=email autocomplete=email></label>
          <fieldset><legend>固定電話</legend>
            <input id=area aria-label=市外局番 autocomplete=tel-area-code maxlength=2 pattern="[0-9]{2}">
            <input id=prefix aria-label=市内局番 autocomplete=tel-local-prefix maxlength=4 pattern="[0-9]{4}">
            <input id=suffix aria-label=加入者番号 autocomplete=tel-local-suffix maxlength=4 pattern="[0-9]{4}">
          </fieldset>''', {'mail':'synthetic@example.invalid'},
         dict(reasons=('市外局番', '市内局番', '加入者番号', 'Profile 無可用資料'))),
    ])


def taiwan_floor(f):
    score(f, [
        ('tw-floor-building', '<label>樓層<input id=level></label><label>大樓名稱<input id=tower></label>',
         {'level':'7','tower':'測試大樓'}, {}),
        ('tw-floor-room', '''<fieldset><legend>地址</legend>
          <label>路名<input id=street></label><label>號<input id=door></label>
          <label>樓層<input id=level></label><label>室<input id=room></label></fieldset>''',
         {'street':'測試路','door':'8','level':'7','room':'3'}, {}),
        ('tw-room-number', """<label>路名<input id=street></label><label>大樓名稱<input id=tower></label>
           <label>樓層<input id=level></label><label>室號<input id=room></label>""",
         {'street':'測試路','tower':'測試大樓','level':'7','room':'3'}, {}),
        ('tw-room-address', '<fieldset><legend>地址</legend><label>室號<input id=room></label></fieldset>',
         {'room':'3'}, {}),
        ('tw-room-unrelated', '<fieldset><legend>會議室預約</legend><label>室號<input id=room></label></fieldset>', {}, {}),
        ('tw-floor-existing', '<label>樓層<input id=level value="9"></label>', {}, {}),
    ])
