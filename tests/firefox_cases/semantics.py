"""Name abbreviations, misleading substrings and subjects outside the profile."""
from firefox_forms import score
from .common import IDENTITY, MAIL


def names(f):
    cases = [
        ('abbreviation-inside-word', IDENTITY + """
            <label>School name<input id=s></label><label>Shelf name<input id=h></label>
            <label>Travel name<input id=t></label><label>Model name<input id=o></label>
            <label>Festival name<input id=v></label>""",{'g':'Robin'},
         dict(reasons=('School name','Shelf name','Travel name','Model name','Festival name'))),
        ('tokens-preserved', """<label>Personal detail<input id=a name="customer.fname"></label>
            <label>Personal detail<input id=b name="customer_lname"></label>
            <input id=c name="profile[fname]"><input id=d name="buyerLName">""",
         {'a':'Robin','b':'Example','c':'Robin','d':'Example'},{}),
        ('name-order', """<label>Your name (first)<input id=a></label>
            <label>Your name (last)<input id=b></label>
            <label>Your name<input id=c></label>""",{'c':'Robin Example'},
         dict(reasons=('Your name (first)','Your name (last)','無法判定'))),
        ('qualified-name', """<label>First legal name<input id=a></label>
            <label>Last legal name<input id=b></label><label>Full legal name<input id=c></label>
            <label>First official name<input id=d autocomplete=given-name></label>""",
         {'a':'Robin','b':'Example','c':'Robin Example','d':'Robin'},{}),
        ('unrelated-caption', """<label>School name<input id=a name="name"></label>
            <label>First name of a pet<input id=b name="first_name" autocomplete=given-name></label>
            <label>Project name<input id=c aria-label="Full name"></label>
            <label>Pet’s last name<input id=d></label>
            <label>Email<input type=email id=e></label>""",{'e':MAIL},
         dict(reasons=('School name','First name of a pet','Full name','Pet’s last name','用途不是本人聯絡資料'))),
        ('different-subject', """<fieldset><legend>Pet details</legend>
            <label>Name<input id=a autocomplete=name></label>
            <fieldset><legend>Contact</legend><label>First name<input id=b></label></fieldset></fieldset>
            <fieldset><legend>Pet owner</legend><label>First name<input id=c></label>
            <label>Last name<input id=d></label></fieldset>""",{'c':'Robin','d':'Example'},
         dict(reasons=('Pet details','人物歸屬不明'))),
        ('owner-to-pet', IDENTITY + """<fieldset><legend id=subject>Your details</legend>
            <label>Family name<input id=a></label></fieldset>""",{'g':'Robin'},
         dict(before="document.getElementById('subject').textContent='Pet details'")),
    ]
    score(f,cases)


def purposes(f):
    cases=[
        ('reservation-numbers', """
          <label>Capacity<input id=a type=number></label>
          <label>Electricity<input id=b></label><label>Velocity<input id=c></label>
          <label>Real estate<input id=d></label><label>City<input id=e></label>
          <label>State<input id=f></label>""",{'e':'Delft','f':'Sample Province'},
         dict(reasons=('Capacity','Electricity','Velocity','Real estate'))),
        ('equipment-survey', """
          <label>Headphones<input id=a></label><label>Phone model<input id=b name=phone></label>
          <label>Mobile app<input id=c></label><label>Phone operating system<input id=d></label>
          <label>Telephone number<input id=e></label>""",{'e':'0200000000'},
         dict(reasons=('Headphones','Phone model','Mobile app','Phone operating system'))),
        ('technical-addresses', """
          <label>IP address<input id=a name=address></label>
          <label>Web address<input id=b></label><label>ZIP archive<input id=c></label>
          <label>Home address<input id=d></label><label>ZIP / Postal code<input id=e></label>
          <label>Website<input id=f name=address type=url></label>""",
         {'d':'1 Sample Lane','e':'1234AB'},dict(reasons=('IP address','Web address','ZIP archive','Website'))),
        ('message-form', """
          <label>Your email address<input type=email id=a></label>
          <label>Email subject<input id=b name=email></label>
          <label>Email message<textarea id=c></textarea></label>
          <label>Describe your city<textarea id=d name=city></textarea></label>
          <label>Email notification frequency<input id=e></label>
          <label>Can we email you?<input id=f></label>""",{'a':MAIL},
         dict(reasons=('Email subject','Email message','Describe your city','frequency','Can we email you'))),
        ('employer-details', """
          <label>Company name<input id=a></label><label>Company size<input id=b name=company></label>
          <label>Company website<input id=c></label><label>Company industry<input id=d></label>
          <label>Company profile<textarea id=e></textarea></label>
          <label>Employer address<input id=f></label>""",{'a':'Sample Workshop'},
         dict(reasons=('Company size','Company website','Company industry','Company profile','Employer address'))),
        ('identifier-boundaries', """
          <input id=a name=capacity><input id=b name=fieldVelocity><input id=c name=realEstate>
          <input id=d name=mobileApp><input id=e name=headphones><input id=f name=app.zipArchive>
          <input id=g name=billingCity><input id=h name=contact.mobilePhone>
          <input id=i name="shipping[state]"><input id=j name=postalCode><input id=k name=shipAddress>""",
         {'g':'Delft','h':'0200000000','i':'Sample Province','j':'1234AB','k':'1 Sample Lane'},
         dict(reasons=('capacity','fieldVelocity','realEstate','headphones','mobileApp','zipArchive'))),
        ('representation-change', IDENTITY + """
          <label id=question>Phone number<input type=tel id=cell name=phone></label>""",
         {'g':'Robin'},dict(before="document.getElementById('question').firstChild.data='Phone type'")),
    ]
    score(f,cases)


def input_types(f):
    cases=[
      ('telephone-name-conflict', IDENTITY+"""
        <label>First name<input type=tel id=a></label>
        <label>City<input type=tel id=b></label>
        <label>Contact mail<input type=tel id=c></label>
        <label>姓<input type=tel id=d autocomplete=family-name></label>""",
       {'g':'Robin'},dict(reasons=('輸入類型','First name','City','Contact mail','姓'))),
      ('email-instead-of-name', """<label>Name (first)<input id=a type=email></label>
        <label>Nom de famille<input id=b type=email></label><label>郵便番号<input id=c type=email></label>
        <label>Courriel<input type=email id=d></label>""",
       {'d':MAIL},dict(reasons=('輸入類型','Name (first)','Nom de famille','郵便番号'))),
      ('token-type-conflict', """<label>Contact<input id=a type=tel autocomplete=email></label>
        <label>Contact<input id=b type=email autocomplete=tel></label>
        <label>Contact<input id=c type=email autocomplete=email></label>
        <label>Contact<input id=d type=tel autocomplete=tel></label>""",
       {'c':MAIL,'d':'0200000000'},dict(reasons=('輸入類型',))),
      ('telephone-postal-conflict', """<label>Postal code<input id=a type=tel autocomplete=tel></label>
        <label>Phone number<input id=b type=tel autocomplete=postal-code></label>
        <label>Postal code<input id=c type=tel autocomplete=postal-code></label>
        <label>Phone number<input id=d type=tel autocomplete=tel></label>""",
       {'c':'1234AB','d':'0200000000'},dict(reasons=('輸入類型','Postal code','Phone number'))),
      ('mobile-keypads', """<label>Postal code<input type=tel id=a autocomplete=postal-code></label>
        <label>電話番号<input type=tel id=b></label><label>E-mail<input type=email id=c></label>""",
       {'a':'1234AB','b':'0200000000','c':MAIL},{}),
      ('segmented-tel', """<div><input id=a type=tel maxlength=3 autocomplete=tel-area-code>
        <input id=b type=tel maxlength=3 autocomplete=tel-local-prefix>
        <input id=c type=tel maxlength=4 autocomplete=tel-local-suffix></div>""",
       {'a':'020','b':'000','c':'0000'},{}),
      ('change-to-tel', IDENTITY+'<label>City<input id=town></label>',{'g':'Robin'},
       dict(before="document.getElementById('town').type='tel'")),
    ]
    score(f,cases)


def state_select(f):
    """Exercise the code-only US profile through Firefox's actual popup."""
    base = '<option value="">Select state</option>'
    valid = '<option value=CA>California</option><option value=NY>New York</option>'

    def controls(options):
        return ('<label>State<select id=state name=state autocomplete=address-level1>'
                + options + '</select></label><label>City<input id=city value=Keep></label>')

    score(f, [
        ('state-code-matches', controls(base + valid), {'state':'CA'}, {}),
        ('state-code-ambiguous', controls(base + valid +
         '<option value=US-CA>California duplicate</option>'), {}, {}),
        ('state-code-conflicting-label', controls(base +
         '<option value=NY>California</option>'), {}, {}),
        ('state-code-disabled-choice', controls(base +
         '<option value=CA disabled>California</option>'), {}, {}),
        ('state-code-disabled-group', controls(base +
         '<optgroup label=Unavailable disabled><option value=CA>California</option></optgroup>'), {}, {}),
        ('state-code-hidden-choice', controls(base +
         '<option value=CA hidden>California</option>'), {}, {}),
        ('state-code-disabled-duplicate', controls(base + valid +
         '<option value=CA disabled>Archived</option>'), {}, {}),
        ('state-code-opaque-unique', controls(base +
         '<option value=101>California</option><option value=102>New York</option>'), {'state':'101'}, {}),
        ('state-code-opaque-duplicate', controls(base +
         '<option value=101>New York</option><option value=101>California</option>'), {}, {}),
        ('state-code-opaque-disabled-duplicate', controls(base +
         '<option value=101 disabled>Archived</option><option value=101>California</option>'), {}, {}),
        ('state-code-only-shortlist', controls(base +
         '<option value=CA>CA</option><option value=NY>NY</option>'), {'state':'CA'}, {}),
        ('state-code-only-opaque-value', controls(base +
         '<option value=101>CA</option><option value=102>NY</option>'), {'state':'101'}, {}),
        ('state-code-only-contradictory-known-value', controls(base +
         '<option value=NY>CA</option>'), {}, {}),
        ('state-code-only-two-valid-candidates', controls(base +
         '<option value=100>CA</option><option value=CA>California</option>'), {}, {}),
        ('state-code-only-disabled-duplicate-id', controls(base +
         '<option value=101 disabled>CA</option><option value=101>CA</option>'), {}, {}),
        ('state-code-only-neither-name-nor-code', controls(base +
         '<option value=CA>New York</option>'), {}, {}),
        ('state-code-preserve-existing', controls(base +
         '<option value=CA>California</option><option value=NY selected>New York</option>'), {}, {}),
    ])


def country_select(f):
    """Taiwan profile with international country lists, including contradictory IDs."""
    base = '<option value="">選擇國家</option>'
    def form(options):
        return ('<label>國家<select id=country name=country autocomplete=country>'
                + base + options + '</select></label><label>城市<input id=city value=Keep></label>')
    score(f, [
        ('country-taiwan', form('<option value=TWN>台灣</option><option value=JP>日本</option>'), {'country':'TWN'}, {}),
        ('country-contradictory-label', form('<option value=JP>台灣</option>'), {}, {}),
        ('country-contradictory-value', form('<option value=TW>日本</option>'), {}, {}),
        ('country-shown-label-conflict', form('<option value=TW label=日本>台灣</option>'), {}, {}),
        ('country-unavailable', form('<option value=TW disabled>臺灣</option>'), {}, {}),
        ('country-duplicate-value', form('<option value=101 disabled>其他</option><option value=101>臺灣</option>'), {}, {}),
        ('country-opaque-unique', form('<option value=101>臺灣</option><option value=102>日本</option>'), {'country':'101'}, {}),
    ])


def calling_code_select(f):
    """Preview must not offer a disabled or internally contradictory calling code."""
    def form(options):
        return ('<label>電話國碼<select id=code name=calling-code autocomplete=tel-country-code>'
                '<option value="">選擇國碼</option>' + options +
                '</select></label><label>姓名<input id=protected value=Keep></label>')
    score(f, [
        ('calling-code-unique-plain', form('<option value=886>臺灣</option><option value=81>日本</option>'),
         {'code':'886'}, {}),
        ('calling-code-unique-international', form('<option value=+886>Taiwan (+886)</option>'),
         {'code':'+886'}, {}),
        ('calling-code-prefix-valid', form('<option value=+886>+886 臺灣</option>'), {'code':'+886'}, {}),
        ('calling-code-prefix-parentheses-valid', form('<option value=886>（＋８８６）台灣</option>'), {'code':'886'}, {}),
        ('calling-code-prefix-number-conflict', form('<option value=886>+81 Taiwan</option>'), {}, {}),
        ('calling-code-prefix-country-conflict', form('<option value=886>+886 Japan</option>'), {}, {}),
        ('calling-code-parenthesized-prefix-conflict', form('<option value=886>（＋８１）日本</option>'), {}, {}),
        ('calling-code-both-endpoints-conflict', form('<option value=886>+81 Taiwan (+886)</option>'), {}, {}),
        ('calling-code-two-numbers-conflict', form('<option value=886>+81 +886</option>'), {}, {}),
        ('calling-code-prefix-existing-suffix-valid', form('<option value=886>+886 Taiwan (+886)</option>'), {'code':'886'}, {}),
        ('calling-code-middle-conflict', form('<option value=886>Taiwan (+81) – Mobile</option>'), {}, {}),
        ('calling-code-adjacent-separator-conflict', form('<option value=886>JP:+81／携帯</option>'), {}, {}),
        ('calling-code-second-code-conflict', form('<option value=886>台灣（＋８８６／＋８１）</option>'), {}, {}),
        ('calling-code-middle-valid', form('<option value=886>臺灣（＋８８６）行動電話</option>'), {'code':'886'}, {}),
        ('calling-code-long-number-not-a-code', form('<option value=886>台灣 (+886) 目錄 +12345</option>'), {'code':'886'}, {}),
        ('calling-code-disabled', form('<option value=+886 disabled>台灣</option>'), {},
         dict(reasons=('電話國碼',))),
        ('calling-code-optgroup-disabled', form('<optgroup label=其他 disabled><option value=886>臺灣</option></optgroup>'), {},
         dict(reasons=('電話國碼',))),
        ('calling-code-hidden', form('<option value=886 hidden>臺灣</option>'), {},
         dict(reasons=('電話國碼',))),
        ('calling-code-label-conflict', form('<option value=+886 label="日本 (+81)">台灣</option>'), {},
         dict(reasons=('電話國碼',))),
        ('calling-code-duplicate', form('<option value=+886 disabled>其他</option><option value=+886>台灣</option>'), {}, {}),
        ('calling-code-contradictory-known-name', form('<option value=886>日本</option>'), {},
         dict(reasons=('電話國碼',))),
    ])


def country_select_delayed(f):
    """A later option must still agree with the approved country."""
    delayed_region(f, 'country', '國家', [
        ('matching-code', '<option value=TW>臺灣</option>', 'TW'),
        ('known-alias', '<option value=TWN>Taiwan</option>', 'TWN'),
        ('opaque-id', '<option value=region-1>台灣</option>', 'region-1'),
        ('contradictory-label', '<option value=TW>日本</option>', None),
        ('contradictory-code', '<option value=JP>台灣</option>', None),
        ('ambiguous', '<option value=TWN>台灣</option><option value=101>臺灣</option>', None),
        ('hidden-group', '<optgroup label=其他 hidden><option value=TW>臺灣</option></optgroup>', None),
    ])


def calling_code_select_delayed(f):
    """An explicit Profile code can be approved before this list arrives."""
    delayed_region(f, 'tel-country-code', '電話國碼', [
        ('plain', '<option value=886>臺灣</option>', '886'),
        ('international', '<option value=+886>Taiwan (+886)</option>', '+886'),
        ('country-conflict', '<option value=+886>日本</option>', None),
        ('code-conflict', '<option value=886 label="台灣 (+81)">台灣</option>', None),
        ('prefix-conflict', '<option value=886>+81 臺灣</option>', None),
        ('middle-conflict', '<option value=886>Taiwan (+81) – Mobile</option>', None),
        ('middle-valid', '<option value=886>台灣（＋８８６）行動電話</option>', '886'),
        ('ambiguous', '<option value=886>台灣</option><option value=+886>臺灣</option>', None),
        ('hidden-group', '<optgroup hidden><option value=+886>臺灣</option></optgroup>', None),
        ('unproven-opaque', '<option value=region-1>台灣 (+886)</option>', None),
    ])


def delayed_region(f, role, label, cases):
    import json
    failures=[]
    for variant, option_markup, expected in cases:
        name=f'late-{role}-{variant}'
        f.open('''
          <label>電子郵件<input id=mail autocomplete=email></label>
          <label>''' + label + '''<select id=country autocomplete="''' + role + '''"><option value="">請選擇</option></select></label>
          <label>備註<input id=note value=Keep></label>
          <script>
            let loaded=false;
            mail.addEventListener('change',()=>{
              if(!loaded && mail.value) {
                loaded=true;
                setTimeout(()=>country.insertAdjacentHTML('beforeend', ''' + json.dumps(option_markup) + '''),60);
              }
            });
          </script>''')
        original=f.controls()
        rows=f.preview()
        assert len(rows)==2 and all(checked for _,checked in rows) and f.controls()==original, (name,rows)
        report=f.perform('apply')
        required={'mail':['test@example.invalid',1], 'country':[expected or '',int(bool(expected))], 'note':['Keep',0]}
        actual=f.controls()
        f.perform('undo')
        restored=f.controls()
        if actual!=required:
            failures.append((name,report,actual))
            continue
        assert restored=={'mail':['',2],'country':['',2 if expected else 0],'note':['Keep',0]}, (name,restored)
        print(f'PASS {name}: no additional input or submission',flush=True)
    assert not failures, failures
