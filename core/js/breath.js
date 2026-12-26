// DL Sun Analysis - a pause between two portions of work, in which the page can draw and answer. Unlike a timer it is not slowed
// down to once a second when the page lies behind another window.
const calls = new MessageChannel(), waiting = [];
calls.port1.onmessage = () => waiting.shift()();
export const breath = () => (globalThis.scheduler?.postTask ? scheduler.postTask(() => {}, { priority: "background" }) : new Promise((r) => { waiting.push(r); calls.port2.postMessage(0); }));
