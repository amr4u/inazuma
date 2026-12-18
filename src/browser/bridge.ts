import { capturePage, currentTarget } from './capture';
import { beginWatching, nextStep, applyStep, endWatching, stopWatching } from './steps';
import { applyActions, discardHistory, isFilling } from './filler';

export function bootContent(): void {
  browser.runtime.onMessage.addListener((message: any) => {
    if (message?.type === 'beginSteps') return Promise.resolve(beginWatching(message.id,message.origin,message.expires));
    if (message?.type === 'nextStep') return nextStep(message.id);
    if (message?.type === 'applyStep') return applyStep(message.id,message.actions);
    if (message?.type === 'endSteps') { endWatching(message.id); return Promise.resolve(true); }
    if (message?.type === 'capture') {
      stopWatching();
      if(isFilling()) return Promise.reject(new Error('填寫中，請稍候'));
      discardHistory();
      return Promise.resolve(capturePage());
    }
    if (message?.type === 'checkTargets') return Promise.resolve(
      message.ids.length > 0 && message.ids.every((id:string) => !!currentTarget(id)));
    if (message?.type === 'apply') return Promise.resolve(applyActions(message.actions));
    if (message?.type === 'undo') { stopWatching(); return applyActions([],true); }
    return undefined;
  });
}
