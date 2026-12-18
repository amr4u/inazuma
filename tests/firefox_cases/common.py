"""Shared synthetic profile and native Firefox interactions."""


PROFILE = dict(given_name='Robin', family_name='Example', city='Delft',
               email='robin@example.invalid', phone='0200000000', postal_code='1234AB')
MAIL = PROFILE['email']


IDENTITY = '<label>Given name<input id=g name=g autocomplete=given-name></label>'
CONTACT = """<div id=stage>
    <label>Email<input type=email id=mail name=mail autocomplete=email></label>
    <label>City<input id=town name=town autocomplete=address-level2></label></div>"""


def send_keys(d, selector, keys):
    target = d.call('WebDriver:FindElement', using='css selector', value=selector)['value']
    d.call('WebDriver:ElementSendKeys', id=next(iter(target.values())), text=keys)


def open_panel(f):
    """Open Firefox's extension list and operate the actual popup document.
    Marionette cannot switch frames into a remote XUL panel. Use Firefox's
    getViews API from the same add-on's tab to click its regular DOM buttons.
    """
    d = f.d
    f.activate()
    addon = d.manifest['browser_specific_settings']['gecko']['id']
    widget = ''.join(c if c.isalnum() or c in '_-' else '_' for c in addon.lower())

    def press(selector):
        target = d.call('WebDriver:FindElement',using='css selector', value=selector)['value']
        d.call('WebDriver:ElementClick',id=next(iter(target.values())))

    d.call('Marionette:SetContext',value='chrome')
    try:
        press('#unified-extensions-button')
        d.until(f"!!document.querySelector('#{widget}-BAP')?.getClientRects().length")
        press('#' + widget + '-BAP')
        d.until(f"!!document.querySelector('#PanelUI-webext-{widget}-BAV browser')?.getClientRects().length")
    finally:
        d.call('Marionette:SetContext',value='content')

    panel = "browser.extension.getViews({type:'popup'}).find(v=>v!==window)?.document"
    d.until(panel+".getElementById('ready')?.hidden===false")
    def act(key):
        d.js("""
            const panel=""" + panel + """;
            const btn = panel.getElementById(arguments[0]);
            if(!btn.getClientRects().length || btn.disabled) throw Error('unavailable '+btn.id);
            btn.scrollIntoView({block:'center'});
            btn.click();
        """, key)
        d.until(panel+".getElementById('fill')?.disabled===false")
        return d.js("return "+panel+".getElementById('message').innerText")

    return panel,act
