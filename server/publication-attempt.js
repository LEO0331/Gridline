// An attempt is intentionally single-use. A conflict must start a fresh attempt
// against the newly fetched baseline; an unvalidated candidate cannot be committed.
const transitions = Object.freeze({
  baseline: ['collected','failed'],
  collected: ['validated','failed'],
  validated: ['archived','failed'],
  archived: ['ready','failed'],
  ready: ['retry','unchanged','committed','failed'],
  committed: ['published','retry','failed'],
  retry: [], unchanged: [], published: [], failed: [],
});
function createPublicationAttempt() {
  let state='baseline';
  return {
    get state(){return state;},
    advance(next){
      if(!transitions[state].includes(next))throw Error('Illegal publication transition: '+state+' -> '+next);
      state=next;
      return state;
    },
    assertPhase(expected){if(state!==expected)throw Error('Publication requires '+expected+'; current phase '+state);},
  };
}
module.exports={createPublicationAttempt};
