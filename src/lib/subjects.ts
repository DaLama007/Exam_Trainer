export const subjects = [
  'AMINF',
  'SCIPR',
  'TEINN',
  'PHYSI',
  'ECOFI',
  'ANGLA',
  'ALLEM',
  'COMME',
  'FRANC',
  'MATH1',
  'MATH2',
  'PHILO'
] as const;

export type SubjectId = (typeof subjects)[number];

export const subjectNames: Record<SubjectId, string> = {
  AMINF: 'AMINF',
  SCIPR: 'SCIPR',
  TEINN: 'TEINN',
  PHYSI: 'PHYSI',
  ECOFI: 'ECOFI',
  ANGLA: 'ANGLA',
  ALLEM: 'ALLEM',
  COMME: 'COMME',
  FRANC: 'FRANC',
  MATH1: 'MATH1',
  MATH2: 'MATH2',
  PHILO: 'PHILO'
};
