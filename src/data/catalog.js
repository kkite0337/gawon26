export const CHALLENGES = [
  { id: 'c1', name: '물 2L 마시기', points: 1 },
  { id: 'c2', name: '산책 30분', points: 2 },
  { id: 'c3', name: '책 20쪽 읽기', points: 3 },
  { id: 'c4', name: '7시 전 기상', points: 2 },
  { id: 'c5', name: '운동 40분', points: 4 },
]

export const REWARDS = [
  { id: 'r1', name: '카페 음료', cost: 4 },
  { id: 'r2', name: '영화 한 편', cost: 6 },
  { id: 'r3', name: '원하는 저녁', cost: 8 },
  { id: 'r4', name: '반나절 자유', cost: 10 },
]

export const BOARD_ROLES = {
  g: {
    board: 'g',
    title: 'G챌린지',
    challengerId: 'kkite',
    challengerName: '가연',
    verifierId: 'cjftn88',
    verifierName: '원규',
  },
  w: {
    board: 'w',
    title: 'W챌린지',
    challengerId: 'cjftn88',
    challengerName: '원규',
    verifierId: 'kkite',
    verifierName: '가연',
  },
}
