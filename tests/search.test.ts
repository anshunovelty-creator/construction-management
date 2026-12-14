import { expect, it } from 'vitest';
import { matches, searchRank } from '@/lib/search';

it('finds names as typed, and with a slip or two', () => {
  expect(searchRank('ramesh', 'Ramesh Kumar')).toBe(0);
  expect(searchRank('kumar ram', 'Ramesh Kumar')).toBe(0);
  expect(searchRank('rmesh', 'Ramesh Kumar')).toBe(1); // missing letter
  expect(searchRank('rmaesh', 'Ramesh Kumar')).toBe(1); // swapped letters
  expect(searchRank('jayraj', 'JAIRAJ Infra Engineering')).toBe(1); // wrong letter
  expect(searchRank('abinfra', 'AB Infra')).toBe(1); // no space
  expect(searchRank('cemnt', 'Cement OPC 53')).toBe(1);
  expect(searchRank('engneering infr', 'Jayraj Infra Engineering')).toBe(1);
  expect(searchRank('', 'Anything')).toBe(0);
});

it('does not stretch too far', () => {
  expect(matches('xyz', 'Ramesh')).toBe(false); // short words must be exact
  expect(matches('sur', 'Suresh')).toBe(true);
  expect(matches('suresh', 'Mahesh')).toBe(false); // two slips in six letters
  expect(matches('9876', '98761 23450')).toBe(true);
  expect(matches('9867', '98761 23450')).toBe(false); // numbers exact
  expect(matches('ramesh xyz', 'Ramesh Kumar')).toBe(false); // every word must be found
});
