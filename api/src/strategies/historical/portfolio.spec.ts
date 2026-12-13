import { replay } from './portfolio';
const marks = [
  { A: 100, B: 100 },
  { A: 200, B: 100 },
  { A: 220, B: 100 },
];
const targets = [
  { A: 0.5, B: 0 },
  { A: 0, B: 0 },
  { A: 0, B: 0 },
];
it('waits a session before buying and selling and charges both fills', () => {
  const points = replay(marks, targets, 10);
  expect(points[0]).toEqual([10000, 0, 0, 0, 0, 0]);
  expect(points[1].slice(0, 3)).toEqual([9995, 5, 1]);
  expect(points[2]).toEqual([10489.5, 10.5, 2, 0, 0, 0]);
  expect(() => replay(marks, targets, 20)).toThrow('Invalid run');
});
it('funds equally sized buys after fees without borrowing or using future marks', () => {
  const all = targets.map(() => ({ A: 0.5, B: 0.5 }));
  const points = replay(marks, all, 10);
  expect(points[1][4]).toBe(points[1][5]);
  expect(points[1][0]).toBeCloseTo(9990.01, 2);
  expect(
    replay([...marks.slice(0, 2), { A: 1, B: 999 }], all, 10).slice(0, 2),
  ).toEqual(points.slice(0, 2));
});

it('charges no destination fee on buys or sales in the zero-cost run', () => {
  const points = replay(marks, targets, 0);
  expect(points[1].slice(0, 3)).toEqual([10000, 0, 1]);
  expect(points[2].slice(0, 3)).toEqual([10500, 0, 2]);
  expect(() => replay(marks, targets, 1)).toThrow('Invalid run');
});
