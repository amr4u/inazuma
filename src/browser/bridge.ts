import { capturePage, currentTarget } from './capture';
import { applyActions, discardHistory } from './filler';

export function bootContent(): void {
  browser.runtime.onMessage.addListener((message: any) => {
    if (message?.type === 'capture') { discardHistory(); return Promise.resolve(capturePage()); }
    if (message?.type === 'checkTargets') return Promise.resolve(
      message.ids.length > 0 && message.ids.every((id:string) => !!currentTarget(id)));
    if (message?.type === 'apply') return Promise.resolve(applyActions(message.actions));
    if (message?.type === 'undo') return applyActions([],true);
    return undefined;
  });
}
