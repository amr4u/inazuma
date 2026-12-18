"""Frozen synthetic cross-language cases. Revisions require a new test set."""
from collections import Counter
from html import escape

# The oracle is independent of the extension and the setup code.
VALUES = {'a':'Robin','b':'Example','c':'Delft','d':'1234AB','e':'0200000000','f':'robin@example.invalid'}


def fields(words, arrangement):
    cells=[]
    for key, word in zip('abcdef', words.split('|'), strict=True):
        title=escape(word)
        tag=f'<input id="{key}">'
        if arrangement=='nested':
            cell=f'<label>{title}{tag}</label>'
        elif arrangement=='linked':
            cell=f'<div><label for="{key}">{title}</label><span>{tag}</span></div>'
        elif arrangement=='description':
            cell=f'<dt>{title}</dt><dd>{tag}</dd>'
        elif arrangement=='table':
            cell=f'<tr><th>{title}</th><td>{tag}</td></tr>'
        elif arrangement=='aria':
            cell=f'<span id="label-{key}">{title}</span><input id="{key}" aria-labelledby="label-{key}">'
        else:
            raise ValueError(arrangement)
        cells.append(cell)
    return ''.join(cells)


CASES = [
    ('pl-workshop', '<fieldset><legend>Dane osobowe</legend>'+
     fields('Imię|Nazwisko|Miejscowość|Kod pocztowy|Telefon|E-mail','linked')+"""</fieldset>
        <fieldset><legend>Osoba towarzysząca</legend><label>E-mail<input type=email id=z></label></fieldset>""",
     VALUES, ('人物歸屬不明',)),
    ('sv-club', fields('Förnamn|Efternamn|Ort|Postnummer|Mobilnummer|E-post','nested')+
     '<section aria-label="Medföljande 1"><label>Ort<input id=z></label></section>',
     VALUES, ('人物歸屬不明',)),
    ('ro-studio', fields('Prenume|Nume de familie|Localitate|Cod poștal|Telefon|Adresă de e-mail','aria')+
     '<label>Număr de invitație<input id=z></label>',
     VALUES, ('Număr de invitație','無法判定')),
    ('ko-trip', '<table>'+fields('이름|성|시·군·구|우편번호|휴대폰|전자우편','table')+
     '</table><fieldset><legend>동반자 2</legend><label>전자우편<input id=z type=email></label></fieldset>',
     VALUES, ('人物歸屬不明',)),
    ('id-arts', fields('Nama depan|Nama belakang|Kota|Kode pos|Telepon|Email','nested')+
     '<div role=group aria-label="Pendamping"><label>Kota<input id=z></label></div>',
     VALUES, ('人物歸屬不明',)),
    ('it-class', '<dl>'+fields('Nome|Cognome|Città|CAP|Telefono|E-mail','description')+
     '</dl><label>Azienda<input id=z></label>',
     VALUES, ('Azienda','無可用資料')),
    ('ar-rtl', """<section lang=ar dir=rtl>
        <label>الاسم الأول<input id=a autocomplete="section-self given-name"></label>
        <label>اسم العائلة<input id=b autocomplete="section-self family-name"></label>
        <label>المدينة<input id=c autocomplete="section-self address-level2"></label>
        <label>الرمز البريدي<input id=d autocomplete="section-self postal-code"></label>
        <label>الهاتف<input id=e type=tel autocomplete="section-self tel"></label>
        <label>البريد الإلكتروني<input id=f type=email autocomplete="section-self email"></label>
        <label>المرجع<input id=z readonly value="R"></label></section>""",
     VALUES, ()),
    ('en-visit', """<fieldset><legend>Visitor details</legend>
        <label>Forename<input id=a></label><label>Surname<input id=b></label>
        <label>Locality<select id=c><option value="">Choose</option><option value=nl01>Delft</option>
          <option value=nl02>Leiden</option></select></label>
        <label>Postal code<input id=d></label><label>Telephone<input id=e value="Keep"></label>
        <label>E-mail<input id=f></label></fieldset>""",
     {**{k:v for k,v in VALUES.items() if k!='e'},'c':'nl01'}, ('已有內容',)),
    ('de-seminar', '<dl>'+fields('Vorname|Nachname|Ort|Postleitzahl|Telefon|E-Mail','description')+
     '</dl><label>Firma<input id=z></label>', VALUES, ('無可用資料',)),
    ('ja-class', '<table>'+fields('名|姓|市区町村|郵便番号|電話番号|メールアドレス','table')+
     '</table><label>クラス記号<input id=z></label>', VALUES, ('無法判定',)),
]


def transfer(f,cases=CASES):
    counts=Counter()
    for name,html,expected,reasons in cases:
        f.open(html)
        initial=f.controls()
        rows=f.preview()
        skipped=f.d.js("return document.getElementById('unfilled-list').textContent")
        assert f.controls()==initial, name+' preview wrote to form'
        selected=sum(checked for _,checked in rows)
        report=f.perform('apply') if selected else ''
        after=f.controls()
        assert set(after)==set(initial), name
        misses=[k for k,v in expected.items() if after[k]!=[v,1]]
        extra=[k for k in initial if k not in expected and after[k]!=initial[k]]
        incorrect=[k for k in misses if after[k]!=initial[k]]
        missing_reasons=[reason for reason in reasons if skipped.count(reason)<reasons.count(reason)]
        writes=sum(row[1] for row in after.values())
        if selected:
            assert f'已填寫 {writes} 欄' in report,(name,report)
            undo=f.perform('undo')
            assert f'已復原 {writes} 欄' in undo,(name,undo)
        final=f.controls()
        restored=all(final[k]==[row[0],2*after[k][1]] for k,row in initial.items())
        precise=not misses and not extra and not missing_reasons and len(rows)==len(expected) and restored
        counts.update(pages=1,passed=int(precise),expected=len(expected),correct=len(expected)-len(misses),
                      extra=len(extra),wrong=len(incorrect),restored=int(restored))
        print('PASS' if precise else 'FAIL',name,'miss',misses,'extra',extra,
              'wrong',incorrect,'missing reasons',missing_reasons,'restored',restored)
    print('TOTAL',dict(counts))
    assert counts['passed']==counts['pages']
