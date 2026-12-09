// 识别率统计口径离线自测：用已知输入验证 BenchmarkAccumulator 的计算，
// 与真实摄像头无关。通过只代表「工具算得对」，不代表「识别率达标」。
import { BenchmarkAccumulator, summarizeResults, BENCHMARK_ORDER } from '../js/modules/RecognitionBenchmark.js';
import { GESTURE_LIBRARY } from '../js/config/gestures.js';

let pass = 0, fail = 0;
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  got=${JSON.stringify(actual)} want=${JSON.stringify(expected)}`}`);
  ok ? pass++ : fail++;
};

// 用例 1：目标 pinch，10 帧中 8 帧有手、5 帧目标手势；3 次触发中 2 次正确
const a = new BenchmarkAccumulator('pinch', 1000);
[0, 1, 2, 3, 4].forEach(() => a.pushSample({ present: true, gesture: 'pinch', fps: 30 }));
[5, 6, 7].forEach(() => a.pushSample({ present: true, gesture: 'fist', fps: 30 }));
[8, 9].forEach(() => a.pushSample({ present: false, gesture: null, fps: 30 }));
a.pushEvent({ id: 'fist', phase: 'start', at: 1200 });
a.pushEvent({ id: 'pinch', phase: 'start', at: 1500 });
a.pushEvent({ id: 'pinch', phase: 'start', at: 1800 });
a.pushEvent({ id: 'pinch', phase: 'end', at: 2000 });
const s = a.summary();
check('总帧数', s.totalFrames, 10);
check('有手帧', s.handFrames, 8);
check('目标帧', s.targetFrames, 5);
check('手部检出率 = 8/10', s.handDetectionRate, 0.8);
check('帧命中率 = 5/8', s.frameAccuracy, 0.625);
check('触发事件数', s.startEvents, 3);
check('正确触发', s.correctStarts, 2);
check('误触发', s.falseStarts, 1);
check('事件命中率 = 2/3', s.eventAccuracy, 0.6667);
check('首次命中延迟 = 1500-1000', s.firstHitMs, 500);
check('平均 fps', s.avgFps, 30);
check('判定为命中', s.verdict, 'hit');

// 用例 2：完全没检测到手 —— 分母为 0 必须返回 null，不能伪装成 0%
const b = new BenchmarkAccumulator('wave', 0);
b.pushSample({ present: false, gesture: null, fps: 0 });
const sb = b.summary();
check('无手时帧命中率为 null', sb.frameAccuracy, null);
check('无手时检出率 = 0/1', sb.handDetectionRate, 0);
check('无误触发时事件命中率为 null', sb.eventAccuracy, null);
check('无手判定', sb.verdict, 'no-hand');

// 用例 3：有手但一次都没触发 —— 帧命中率可为 0，事件命中率仍为 null
const c = new BenchmarkAccumulator('fist', 0);
c.pushSample({ present: true, gesture: 'circle', fps: 24 });
const sc = c.summary();
check('有手未命中时帧命中率 = 0', sc.frameAccuracy, 0);
check('无事件时事件命中率 = null', sc.eventAccuracy, null);
check('未触发判定', sc.verdict, 'miss');

// 用例 4：跨手势汇总必须分子分母相加，而非百分比取平均
const overall = summarizeResults([s, sb, sc]);
check('汇总总帧 = 10+1+1', overall.totalFrames, 12);
check('汇总有手帧 = 8+0+1', overall.handFrames, 9);
check('汇总帧命中率 = 5/9（不是 (0.625+0+0)/3）', overall.frameAccuracy, 0.5556);
check('汇总事件命中率 = 2/3', overall.eventAccuracy, 0.6667);
check('命中手势数', overall.gesturesHit, 1);

// 用例 5：实测顺序必须与手势库一一对应，无遗漏无臆造
check('实测 8 个手势', BENCHMARK_ORDER.length, 8);
check('顺序无重复', new Set(BENCHMARK_ORDER).size, 8);
check('每个 id 都在手势库中', BENCHMARK_ORDER.every(id => !!GESTURE_LIBRARY[id]), true);

console.log(`\n合计 ${pass + fail} 项：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
