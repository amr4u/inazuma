"""Person boundaries, contacts and conflicting labels."""
from firefox_forms import score
from .common import IDENTITY, MAIL


def languages(f):
    cases = [
        ('nl-workshop', """<fieldset><legend>Workshop registration</legend>
          <label>Voornaam<input id=voor autocomplete=given-name></label>
          <label>Stad<input id=locatie autocomplete=address-level2></label>
          <label>Begeleider<input type=email id=backup></label></fieldset>""",
         {'voor':'Robin','locatie':'Delft'}, dict(reasons=('Begeleider','不明'))),
        ('nl-library', """<div><label>Voornaam<input id=a></label>
          <label>Achternaam<input id=b></label><label>Woonplaats<input id=c></label>
          <label>Telefoonnummer<input id=d></label><label>E-mailadres<input id=e></label>
          <label>Postcode<input id=p></label><label>Leesvoorkeur<input id=r></label></div>""",
         {'a':'Robin','b':'Example','c':'Delft','d':'0200000000','e':MAIL,'p':'1234AB'},
         dict(reasons=('Leesvoorkeur','無法判定'))),
        ('fr-art', """<section aria-label="Vos coordonnées">
          <label>Prénom<input id=x></label><label>Nom de famille<input id=y></label>
          <label>Ville<input id=z></label></section><div role=group aria-label="Accompagnateur 1">
          <label>Courriel<input id=a type=email></label></div>""",
         {'x':'Robin','y':'Example','z':'Delft'}, dict(reasons=('Accompagnateur','不明'))),
        ('es-teams', """<label>Correo electrónico<input id=own type=email></label>
          <h2 id=title>Participante</h2><span id=num>2</span>
          <div role=group aria-labelledby="title num"><label>Nombre<input id=r></label>
          <label>Correo<input id=q type=email></label></div>
          <section aria-label="Acompañante 3"><label>Apellido<input id=s></label></section>""",
         {'own':MAIL}, dict(reasons=('Participante','Acompañante','不明'))),
        ('en-indexed-contacts', """<label>Family name<input id=y></label>
          <label>Email<input id=t type=email name="attendees[0].email"></label>
          <label>Email<input id=u type=email name="attendees[1].email"></label>
          <label>Guest 2 phone<input id=v type=tel></label>""",
         {'y':'Example'}, dict(reasons=('Guest 2','不明'))),
        ('de-relabel', """<label>Vorname<input id=a></label><span id=heading>Meine Daten</span>
          <div role=group aria-labelledby=heading><label>Nachname<input id=b></label></div>""",
         {'a':'Robin'}, dict(before="document.getElementById('heading').textContent='Begleitperson'")),
    ]
    score(f, cases)


def groups(f):
    cases = [
        ('lecture-cards', IDENTITY + """
          <div><h3>Guest 1</h3><div><label>Email<input id=xs type=email></label></div></div>
          <div><h3>Guest 2</h3><label>City<input id=ys></label></div>""",
         {'g':'Robin'},dict(reasons=('Guest 1','Guest 2','不明'))),
        ('stage-tickets', """<label>Correo electrónico<input id=a type=email></label>
          <article><header><h3>Invitado 1</h3></header><label>Nombre<input id=b></label></article>
          <article><header><h3>Invitada 2</h3></header><label>Apellido<input id=c></label></article>""",
         {'a':MAIL},dict(reasons=('Invitado 1','Invitada 2','不明'))),
        ('training-table', """<table>
          <tr><th scope=row>Meine Daten</th><td><label>Vorname<input id=my></label></td></tr>
          <tr><th scope=row>Teilnehmer 2</th><td><label>Vorname<input id=your></label></td></tr>
          <tr><th scope=row>Teilnehmerin 3</th><td><label>Nachname<input id=theirs></label></td></tr>
          </table>""",{'my':'Robin'},dict(reasons=('Teilnehmer 2','Teilnehmerin 3','不明'))),
        ('club-directory', IDENTITY + """
          <label>Email<input id=a name="contacts[0][email]" type=email></label>
          <label>City<input id=b name="contacts.1.city"></label>
          <label>Family name<input id=c name="members_2_name"></label>
          <label>Phone<input id=d autocomplete="section-guest1 tel" type=tel></label>""",
         {'g':'Robin'},dict(reasons=('不明',))),
        ('dual-captions', """<label>Ville<input id=a></label>
          <label>Accompagnant 1<input aria-label="Courriel" id=b type=email></label>
          <section><div role=heading aria-level=3>Accompagnante 2</div>
          <label>Nom de famille<input id=c></label></section>""",
         {'a':'Delft'},dict(reasons=('不明','Accompagnante 2'))),
        ('unassigned-role', IDENTITY + """
          <section aria-label="Emergency contact"><label>Email<input id=a type=email></label></section>
          <div role=group aria-label="Recipient"><label>City<input id=b></label></div>""",
         {'g':'Robin'},dict(reasons=('Emergency contact','Recipient','不明'))),
        ('relabel-after-review', IDENTITY + """
          <section><h2 id=heading>My details</h2><label>City<input id=w></label></section>""",
         {'g':'Robin'}, dict(before="document.getElementById('heading').firstChild.data='Guest 3'")),
        ('separate-owner', """<section><h2>My details</h2><label>Given name<input id=f></label>
          <label>Family name<input id=l></label></section>
          <div><h3>Guest 1</h3><label>City<input id=other></label></div>
          <section><h2>Contact</h2><label>Email<input id=m type=email></label></section>""",
         {'f':'Robin','l':'Example','m':MAIL}, dict(reasons=('Guest 1','不明'))),
    ]
    score(f, cases)


def hierarchy(f):
    cases = [
        ('subheadings', """<article><h2>Guest 1</h2><h3>Contact</h3>
             <label>City<input id=aa></label><h4>Correspondence</h4>
             <label>Email<input type=email id=ab></label>
             <h2>Your details</h2><label>Given name<input id=ac></label></article>""",
         {'ac':'Robin'},dict(reasons=('Guest 1','不明'))),
        ('flat-headings', """<h2>My details</h2><label>Family name<input id=a></label>
             <h2>Participant 2</h2><section><h3>Contact</h3><label>City<input id=b></label></section>
             <h2>My contact</h2><label>Email<input id=c type=email></label>""",
         {'a':'Example','c':MAIL},dict(reasons=('Participant 2','不明'))),
        ('numbered-lists', """<h2>登録情報</h2><label>名<input id=own></label>
             <ol><li><div role=heading aria-level=2>同行者 1</div><h3>連絡先</h3>
                <label>メールアドレス<input id=mail type=email></label></li>
             <li><h2>同伴者 2</h2><h3>連絡先</h3><label>電話番号<input id=tel type=tel></label></li></ol>""",
         {'own':'Robin'},dict(reasons=('同行者','同伴者','不明'))),
        ('labelled-person', IDENTITY + """
             <span id=hint>Guest 4 email</span><label>Contact<input type=email id=x
               aria-labelledby=hint aria-label=Email></label>
             <span id=neutral>City</span><input id=y name=city aria-labelledby=neutral aria-label="Guest 3">""",
         {'g':'Robin'},dict(reasons=('不明',))),
    ]
    score(f, cases)


def repeat(f):
    primary = """<fieldset><legend>Contact details</legend>
        <label>Email<input type=email id=one name=one autocomplete=email></label></fieldset>"""
    twin = primary.replace('one','two')
    cases = [
        ('anonymous-siblings', IDENTITY+primary+twin,
         {'g':'Robin'},dict(reasons=('Contact details','重複','不明'))),
        ('occupied-twin', IDENTITY+primary+twin.replace('id=two','id=two value="Existing"'),
         {'g':'Robin'},dict(reasons=('重複','已有內容'))),
        ('neutral-regions', """<label>姓<input id=s></label><span id=head>聯絡資料</span>
            <section aria-labelledby=head><label>城市<input id=c></label></section>
            <div role=group aria-label="聯絡資料"><label>城市<input id=d></label></div>""",
         {'s':'Example'},dict(reasons=('聯絡資料','重複','不明'))),
        ('late-twin', IDENTITY+primary, {'g':'Robin'},
         dict(before="document.querySelector('form').insertAdjacentHTML('beforeend',"+repr(twin)+")")),
        ('rendered-twin', IDENTITY+primary, {'g':'Robin'},
         dict(before="document.getElementById('g').oninput=e=>e.target.value && document.querySelector('form').insertAdjacentHTML('beforeend',"+repr(twin)+")",
              mounted=('two',))),
        ('distinct-sections', IDENTITY+primary+"""
            <div role=group aria-label="Location"><label>City<input id=city></label></div>""",
         {'g':'Robin','one':MAIL,'city':'Delft'},{}),
    ]
    score(f, cases)


def captions(f):
    cases=[
      ('opposite-names', """<label>姓<input id=a aria-label="Given name"></label>
          <label>名<input id=b aria-label="Family name"></label>
          <label>城市<input id=c></label>""",{'c':'Delft'},dict(reasons=('標籤','不一致'))),
      ('aria-pair', IDENTITY+"""
          <span id=tel>Phone</span><input aria-label="City" aria-labelledby=tel id=a>
          <span id=fam>Family name</span><label>Given name<input id=b aria-labelledby=fam></label>""",
       {'g':'Robin'},dict(reasons=('標籤','不一致'))),
      ('multiple-native', IDENTITY+"""<label for=x>City</label><input id=x><label for=x>Email</label>""",
       {'g':'Robin'},dict(reasons=('標籤','不一致'))),
      ('updated-visible', IDENTITY+"""<label for=k id=cap>Family name</label>
          <input id=k aria-label="Last name">""",{'g':'Robin'},
       dict(before="document.getElementById('cap').textContent='First name'")),
      ('translations', """<label>姓<input id=a aria-label="Family name"></label>
          <label>名<input id=b aria-label="Vorname"></label>
          <label>電子郵件<input type=email id=c aria-label="Courriel"></label>
          <label>城市<input id=d aria-label="Required"></label>""",
       {'a':'Example','b':'Robin','c':MAIL,'d':'Delft'},{}),
      ('non-owner', """<label>Preferred name<input id=a aria-label="Given name"></label>
          <label>City<input id=b></label>""",{'b':'Delft'},{}),
    ]
    score(f,cases)


def two_profiles(f):
    other='casey@example.invalid'
    family="""<fieldset><legend>Emergency contact 1</legend>
        <label>Courriel<input type=email id=contact></label></fieldset>"""
    extra="""<section aria-label="Emergency contact 2">
        <label>City<input id=late></label></section>"""
    recipient="""<fieldset><legend>Recipient 1</legend>
        <label>Woonplaats<input id=to></label></fieldset>"""
    named="""<h3 id=caption>Recipient 2</h3><div role=group aria-labelledby=caption>
        <label>City<input id=late></label></div>"""
    # Selecting the second profile is not consent to fill all its fields.
    f.open(IDENTITY+family.replace('</fieldset>','<label>Förnamn<input id=guestfirst></label></fieldset>'))
    initial=f.controls()
    rows=f.preview('family')
    assert [(label.split(' → ')[-1],checked) for label,checked in rows]==[
        ('Robin',True),(other,False),('Casey',False)],rows
    assert f.d.js("return document.querySelectorAll('#mappings select').length")==1
    f.d.js("""
        const match=[...document.querySelectorAll('#rows label')].find(l=>l.textContent.endsWith(' → Casey'));
        match.querySelector('input').click();
    """)
    assert f.controls()==initial
    status=f.perform('apply')
    assert '已填寫 2 欄' in status and '1 欄未勾選' in status,status
    assert f.controls()==dict(initial,g=['Robin',1],guestfirst=['Casey',1])
    assert '已復原 2 欄' in f.perform('undo')
    assert f.controls()==dict(initial,g=['',2],guestfirst=['',2])
    print('PASS second profile, individual opt-in, no extra mapping or write')

    append="document.querySelector('form').insertAdjacentHTML('beforeend',"
    cases=[
        ('mixed-family', IDENTITY+family+extra, {'g':'Robin'},
         dict(other='family',reasons=('多個','不明'))),
        ('mixed-recipient', IDENTITY+recipient+named, {'g':'Robin'},
         dict(other='recipient',reasons=('多個','不明'))),
        ('new-aria-family', IDENTITY+family, {'g':'Robin'},
         dict(other='family',confirm=(other,),before=append+repr(extra)+")")),
        ('new-aria-recipient', IDENTITY+recipient, {'g':'Robin'},
         dict(other='recipient',confirm=('Ghent',),mounted=('late',),
              before="document.getElementById('g').oninput=e=>e.target.value && "+append+repr(named)+")")),
        ('independent-roles', IDENTITY+family+named, {'g':'Robin','contact':other},
         dict(other='family',confirm=(other,),reasons=('不明',))),
    ]
    score(f,cases)


def cards(f):
    """Unlabelled repeated people can occur without an indexed name or a legend."""
    anchor='<label>City<input id=own autocomplete=address-level2></label>'
    def pair(key):
        return f"""<label>First name<input id={key}n autocomplete=given-name></label>
            <label>Email<input id={key}e type=email autocomplete=email></label>"""
    first='<fieldset>'+pair('a')+'</fieldset>'
    second='<fieldset>'+pair('b')+'</fieldset>'
    base=anchor+'<div id=cards>'+first+'</div>'
    append="document.getElementById('cards').insertAdjacentHTML('beforeend',"+repr(second)+")"
    def row(key):
        return f"""<tr><td><input id={key}n aria-label="Family name" autocomplete=family-name></td>
                <td><input id={key}e type=email aria-label="Email"></td></tr>"""
    def with_cards(html):
        return (anchor+html,{'own':'Delft'},dict(reasons=('重複','人物歸屬不明')))
    cases=[
      ('untitled-fieldsets', *with_cards(first+second)),
      ('unnamed-rows', *with_cards('<table><tbody>'+row('a')+row('b')+'</tbody></table>')),
      ('partially-filled-cards', *with_cards('<div><div>'+pair('a')+'</div><div>'+
          pair('b').replace('id=bn','id=bn value=Manual')+'</div></div>')),
      ('mixed-captions', *with_cards('<ul><li>'+pair('a')+'</li><li>'
          '<label>Prénom<input id=bn></label><label>Courriel<input type=email id=be></label>'
          '<label>Ville<input id=bt></label></li></ul>')),
      ('late-card',base,{'own':'Delft'},dict(before=append,mounted=('bn','be'),preview_values=['Delft','Robin',MAIL],skipped_reason='重複')),
      ('new-card-on-input',base+'<script>document.getElementById("own").addEventListener("input",'
          '()=>{'+append+'},{once:true})</script>',{'own':'Delft'},dict(mounted=('bn','be'),preview_values=['Delft','Robin',MAIL],skipped_reason='重複')),
      ('one-complete-card',base,{'own':'Delft','an':'Robin','ae':MAIL},{}),
      ('hidden-template',anchor+first+second.replace('<fieldset>','<fieldset hidden>'),
          {'own':'Delft','an':'Robin','ae':MAIL},{}),
      ('unrelated-siblings',anchor+first+'<fieldset><label>Confirm email<input id=copy type=email></label></fieldset>',
          {'own':'Delft','an':'Robin','ae':MAIL,'copy':MAIL},{}),
      ('identified-people',anchor+'<section><h2>Your details</h2>'+pair('a')+
          '</section><section><h2>Guest 2</h2>'+pair('b')+'</section>',
          {'own':'Delft','an':'Robin','ae':MAIL},dict(reasons=('Guest 2','不明'))),
    ]
    score(f,cases)
