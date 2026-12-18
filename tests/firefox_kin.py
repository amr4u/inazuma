"""Frozen third holdout: other people with their own editable contact fields."""
from firefox_transfer import transfer

# Separate local oracle. Every omitted control must have an identity reason.
MAIL='robin@example.invalid'
OTHER='人物歸屬不明'
CASES=[
  ('de-hike',"""<fieldset><legend>Ihre Daten</legend><label>Vorname<input id=a></label>
    <label>Ort<input id=b></label></fieldset>
    <section aria-label="Notfallkontakt"><label>Nachname<input id=x></label>
    <label>Telefon<input type=tel id=y></label></section>""",{'a':'Robin','b':'Delft'},(OTHER,)*2),
  ('ja-open-day',"""<label>姓<input id=a></label><label>名<input id=b></label>
    <article><h2>保護者情報</h2><h3>連絡先</h3>
    <label>氏名<input id=x></label><label>メールアドレス<input id=y type=email></label></article>""",
   {'a':'Example','b':'Robin'},(OTHER,)*2),
  ('zh-workshop',"""<label>電子郵件<input id=a type=email></label><span id=label>監護人資料</span>
    <div role=group aria-labelledby=label><fieldset><legend>聯繫方式</legend>
    <label>姓名<input id=x></label><label>電話<input id=y type=tel></label></fieldset></div>""",
   {'a':MAIL},(OTHER,)*2),
  ('fr-mentoring',"""<label>Prénom<input id=a></label><label>Ville<input id=b></label>
    <fieldset><legend>Responsable légal</legend><label>Nom<input id=x></label>
    <label>Courriel<input id=y></label></fieldset>""",{'a':'Robin','b':'Delft'},(OTHER,)*2),
  ('es-workshop',"""<section><h2>Mis datos</h2><label>Apellido<input id=a></label>
    <label>Ciudad<input id=b></label><h2>Contacto de emergencia</h2>
    <label>Nombre<input id=x autocomplete=given-name></label><label>Correo<input id=y type=email></label>
    <h2>Mi teléfono</h2><label>Teléfono<input type=tel id=c></label></section>""",
   {'a':'Example','b':'Delft','c':'0200000000'},(OTHER,)*2),
  ('ko-class',"""<label>이름<input id=a></label><label>성<input id=b></label>
    <table><tr><th scope=row>보호자 정보</th>
    <td><input id=x type=tel aria-label="연락처"></td>
    <td><input id=y autocomplete=email aria-label="전자우편"></td></tr></table>""",
   {'a':'Robin','b':'Example'},(OTHER,)*2),
  ('pt-studio',"""<label>Nome<input id=a></label><label>Sobrenome<input id=b></label>
    <fieldset><legend>Contato de emergência</legend><label>Nome<input id=x></label>
    <label>E-mail<input id=y type=email></label></fieldset>""",{'a':'Robin','b':'Example'},(OTHER,)*2),
  ('nl-club',"""<label>Voornaam<input id=a></label><label>Achternaam<input id=b></label>
    <article><header><h2>Noodcontact</h2></header><div>
    <label>Telefoon<input id=x></label><label>Woonplaats<input id=y></label></div></article>""",
   {'a':'Robin','b':'Example'},(OTHER,)*2),
  ('en-award',"""<label>Contact email<input id=a type=email></label>
    <label>Referee email<input id=x type=email></label><label>Phone<input id=y name="supervisor.phone" type=tel></label>
    <div role=region aria-label="Next of kin"><label>Given name<input id=z></label></div>""",
   {'a':MAIL},(OTHER,)*3),
  ('ar-arts',"""<section lang=ar dir=rtl><label>المدينة<input id=a autocomplete=address-level2></label>
    <label>البريد الإلكتروني<input type=email id=b></label>
    <fieldset><legend>ولي الأمر</legend><label>الهاتف<input id=x type=tel></label>
    <label>الاسم الأول<input id=y autocomplete=given-name></label></fieldset></section>""",
   {'a':'Delft','b':MAIL},(OTHER,)*2),
  ('en-parents',"""<label>First name<input id=a></label><label>Last name<input id=b></label>
    <h2>Parent or guardian</h2><div><label>First name<input id=x></label>
    <label>Email<input id=y type=email></label></div>""",{'a':'Robin','b':'Example'},(OTHER,)*2),
  ('self-descriptions',"""<section aria-label="My contact details">
    <label>My phone<input id=a type=tel></label><label>My email<input id=b type=email></label>
    <label>Family name<input id=c></label><label>Reference number<input id=q></label></section>""",
   {'a':'0200000000','b':MAIL,'c':'Example'},('無法判定',)),
]


def kin(f):
    transfer(f,CASES)
