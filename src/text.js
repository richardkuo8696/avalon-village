// 所有文字都在這裡：角色名稱與原版一致，其他字越少越好，由旁白唸出來。
export const ROLE = {
  merlin: { name: '梅林', tip: '你看得到壞人！別被刺客發現', say: '你是梅林。發紅光的是壞人。偷偷幫大家，別被發現喔！' },
  percival: { name: '派西維爾', tip: '發紫光的，有一位是梅林', say: '你是派西維爾。發紫光的人，有一位是梅林，保護梅林！' },
  loyal: { name: '亞瑟的忠臣', tip: '找出壞人，完成任務', say: '你是亞瑟的忠臣。你是好人，一起找出壞人！' },
  assassin: { name: '刺客', tip: '搞破壞，最後找出梅林', say: '你是刺客。發紅光的是同伴。最後要找出梅林！' },
  morgana: { name: '莫甘娜', tip: '假扮梅林，騙過派西維爾', say: '你是莫甘娜。發紅光的是同伴。假裝自己是梅林！' },
  mordred: { name: '莫德雷德', tip: '梅林看不到你', say: '你是莫德雷德。發紅光的是同伴。梅林看不到你！' },
  oberon: { name: '奧伯倫', tip: '你是壞人，但沒人認識你', say: '你是奧伯倫。你是壞人，可是同伴不認識你。' },
  minion: { name: '莫德雷德的爪牙', tip: '搞破壞，別被抓到', say: '你是莫德雷德的爪牙。發紅光的是同伴。偷偷搞破壞！' },
};
export const PRIVATE = { role: '偷偷看你是誰，不要給別人看！', lady: '噓！偷偷看答案。', last: '最後一關！刺客找梅林，好人找刺客！' };
export const PLACE = { windmill: '風車', mine: '礦坑', church: '教堂', watermill: '水車', castle: '城堡' };

export const GUIDE = [
  { img: ['r-loyal', 'r-minion'], text: '村莊裡有好人，也有壞人。', sub: '好人不知道誰是壞人！' },
  { img: ['a0', 'a2'], badge: 'crown', text: '隊長選幾位朋友出任務。', sub: '隊長每回合換人當' },
  { icon: ['yes', 'no'], text: '大家一起投票。', sub: '超過一半贊成，就出發' },
  { icon: ['sun', 'moon'], text: '隊員偷偷出牌。', sub: '好人出太陽，壞人可以出月亮' },
  { img: ['p-castle', 'dragon'], text: '先拿到三個太陽，好人贏！', sub: '三個月亮，壞人贏' },
  { img: ['r-assassin', 'r-merlin'], icon2: 'target', text: '最後，刺客要猜誰是梅林。', sub: '猜中了，壞人反敗為勝！' },
];
