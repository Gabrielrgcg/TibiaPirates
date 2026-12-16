export function finishPlanning(work){let step;do{step=work.next();}while(!step.done);return step.value;}
