"""Second holdout, frozen before testing. Only synthetic profiles on loopback."""
from firefox_forms import score


def unseen(f):
    cases=[
        ('library-tandem', """<section><h2>Kontakt</h2>
            <label>Förnamn<input id=q aria-label="Given name"></label>
            <label>Nazwisko<input id=w aria-label="姓"></label>
            <label for=t>Mobilnummer</label><span><input id=t></span></section>
            <article><h2>Medföljande</h2><h3>Kontakt</h3><label>Ort<input id=v></label></article>""",
         {'q':'Robin','w':'Example','t':'0200000000'},dict(reasons=('Medföljande','不明'))),
        ('science-night', """<div lang=hu>
            <label>Keresztnév<input autocomplete="section-primary given-name" id=q></label>
            <label>Vezetéknév<input autocomplete="section-primary family-name" id=r></label>
            <label>Település<select id=s autocomplete=address-level2>
              <option value="">–</option><option value=H>Haarlem</option><option value=D>Delft</option>
            </select></label>
            <label>E-mail<input type=email id=m></label>
            <label>Csoport<input id=n value="Kék"></label></div>""",
         {'q':'Robin','r':'Example','s':'D','m':'robin@example.invalid'},dict(reasons=('已有內容',))),
        ('bilingual-desk', """<div><span id=a1>姓</span><input aria-labelledby=a1 id=s>
            <span id=a2>名</span><input aria-labelledby=a2 id=g></div>
            <section aria-label="聯絡資料">
             <label>電話番号<input type=tel id=p></label>
             <label>Postnummer<input id=z></label></section>
            <div role=group aria-label="동반자"><label>전자우편<input id=x type=email></label></div>
            <label>Azienda<input id=y></label>""",
         {'s':'Example','g':'Robin','p':'0200000000','z':'1234AB'},dict(reasons=('無可用資料','不明'))),
        ('local-exhibit', """<label>Localitate<input id=reg></label>
            <label>Cod poștal<input id=zipper maxlength=4></label>
            <label>Adresse de courriel<input id=letters type=email></label>
            <label>Groupe<input value="B" id=b></label>
            <label>Atelier<input id=atelier></label>""",
         {'reg':'Delft','letters':'robin@example.invalid'},
         dict(reasons=('長度限制','已有內容','無法判定'))),
        ('cohort-menu', """<label>Groupe<input id=hidden hidden></label>
            <div id=container></div><script>
            document.getElementById('container').innerHTML='<dl><dt>Voornaam</dt><dd><input id=f></dd>'+
              '<dt>Achternaam</dt><dd><input id=l></dd><dt>Postcode</dt><dd><input id=pc></dd></dl>';
            </script><label>Woonplaats<input id=x name="people.1.location"></label>
            <label>Telefoon<input type=tel id=y disabled></label>""",
         {'f':'Robin','l':'Example','pc':'1234AB'},dict(reasons=('不明',))),
        ('saved-reference-only', """<label>Organisation<input id=missing></label>
            <label>Middle name<input id=middle></label>
            <label>Session code<input id=ref value=Z></label>
            <label>Studio preference<textarea id=me></textarea></label>""",
         {},dict(reasons=('無可用資料','已有內容','無法判定'))),
        ('confirmation-card', """<label>Phone<input id=field aria-label="City"></label>
            <label>Last name<input id=last></label>
            <fieldset><legend>Dane osobowe</legend><label>Imię<input id=first></label>
            <label>Kod pocztowy<input id=pc></label></fieldset>
            <div role=group aria-label="Pendamping"><label>Telepon<input id=tel></label></div>""",
         {'last':'Example','first':'Robin','pc':'1234AB'},dict(reasons=('標籤','不明'))),
        ('maker-day', """<label>Nom de famille<input id=mon required></label>
            <label>Prénom<input id=prenom></label>
            <section><h2>Contact</h2><label>Ville<input id=ville></label>
            <label>Courriel<input type=email id=mail></label></section>
            <fieldset><legend>Coordonnées</legend><label>Téléphone<input id=u></label></fieldset>
            <section aria-label="Coordonnées"><label>Téléphone<input id=v></label></section>""",
         {'mon':'Example','prenom':'Robin','ville':'Delft','mail':'robin@example.invalid'},
         dict(reasons=('重複','不明'))),
    ]
    print('Holdout targets',sum(len(expected) for _,_,expected,_ in cases))
    score(f,cases)
