// One device per tab. Music and the current workshop have separate gains
// and can sleep independently. Keep the device across internal navigation.
let context, suspending = false;
const users = new Set();

export const audioDevice = {
  open() {
    return context ??= new AudioContext();
  },
  wake(owner, resume = true) {
    users.add(owner);
    // A new gesture can arrive before the pending suspend has completed.
    if (resume && (suspending || context.state !== 'running')) {
      suspending = false;
      context.resume().catch(() => {});
    }
  },
  sleep(owner) {
    users.delete(owner);
    if (!users.size && !suspending && context && context.state !== 'closed') {
      suspending = true;
      context.suspend().catch(() => { suspending = false; });
    }
  }
};
