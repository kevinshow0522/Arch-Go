// 十个板块和每个板块能做的事，名字、一句话、次序和图标照定稿的样稿 design/src/boards.mjs。
// 接没接入不写在这里：有对应的模块、会算，才算接入，见 things.ts
import type {Board} from '../core/module-definition.ts';

// module_id 是做这件事的模块，还没有的写 null
type Entry = {icon: string; name: string; note: string; module_id: string | null};
// group 是左边图标栏分的三组。“项目”的首页是全部项目，没有单独的事
type Shelf = {board: Board; name: string; icon: string; group: 1 | 2 | 3; note: string | null; things: Entry[]};

const things = (...rows: [icon: string, name: string, note: string, module_id?: string][]): Entry[] =>
  rows.map(([icon, name, note, module_id = null]) => ({icon, name, note, module_id}));

export const CATALOG: Shelf[] = [
  {board: '项目', name: '项目管理', icon: 'project', group: 1, note: null, things: []},
  {board: '资料', name: '资料库', icon: 'lib', group: 1, note: '事务所攒下来的东西，都在这里找。', things: things(
    ['cases', '案例', '按类型、规模、地区找'],
    ['quote', '规范和政策', '写明现行还是过期'],
    ['cube', '材料样本', '照片、性能、厂家、用在哪'],
    ['result', '做过的成果', '从以前的项目里找'],
    ['user', '专家方法', '大师怎么想、怎么做'],
    ['book', '常用模板', '任务书、汇报册、函件'],
  )},
  {board: '沟通', name: '甲方沟通', icon: 'talk', group: 1, note: '还没立项，或者中途要和甲方谈事。', things: things(
    ['talk', '会议纪要', '录音文字变成决议和分工'],
    ['bell', '会前准备', '要问的问题，能让的地方'],
    ['result', '需求清单', '定了的和没定的分开'],
    ['coin', '设计费建议', '按阶段、人员和范围算'],
    ['send', '往来邮件', '看完来信，先写一稿'],
    ['again', '范围变更', '多做了什么，该加多少'],
  )},
  {board: '研究', name: '前期研究', icon: 'research', group: 2, note: '设计之前要弄清楚的事。', things: things(
    ['ruler', '规划条件', '通知书变成一张指标表'],
    ['map', '地块核对', '面积、重叠和缺项'],
    ['sun', '场地日照', '太阳路径和影子长度'],
    ['image', '踏勘记录', '照片配上位置和发现'],
    ['cases', '找案例', '只借和问题有关的'],
    ['coin', '立项测算', '投资、收入、差多少'],
    ['result', '任务书', '目标、规模、每个房间'],
    ['tower', '选址比较', '几块地放在一起比'],
    ['diagram', '市场对比', '周边同类项目怎么样'],
  )},
  {board: '城市', name: '城市更新', icon: 'city', group: 2, note: '对象是一个片区，不是一栋楼。', things: things(
    ['scan', '城市体检', '问题落到图上'],
    ['map', '专项规划', '目标落到更新单元'],
    ['diagram', '片区策划', '先做哪些，怎么组合'],
    ['result', '实施方案', '谁来做，钱和前提'],
    ['coin', '资金测算', '没到手的钱不算', 'city-funds'],
    ['talk', '意见答复', '意见、依据和怎么改'],
    ['search', '快速初判', '这一轮能定什么'],
    ['folder', '更新项目库', '每个项目走到哪了'],
    ['quote', '申报材料', '对着清单看缺什么'],
  )},
  {board: '设计', name: '建筑设计', icon: 'design', group: 2, note: '从方向到方案。', things: things(
    ['design', '概念方向', '三个以上，放在一起比'],
    ['push', '试体量', '退界、限高、容积率'],
    ['cube', '建模', '做成能改的 SketchUp'],
    ['cad', '平面转 CAD', '房间表变成 DXF 图'],
    ['over', '方案评图', '找出站不住的地方'],
    ['image', '材料比选', '样板、耐久和维护'],
    ['ruler', '车位和疏散', '数量和宽度够不够'],
    ['tower', '立面比选', '同一个角度放着比'],
    ['result', '设计说明', '按方案写成文字'],
  )},
  {board: '室内', name: '室内设计', icon: 'room', group: 2, note: '房间里面的事。', things: things(
    ['cube', '材料配色', '样板、收口和替代料'],
    ['over', '房间单元', '同一种房间，几种摆法'],
    ['cad', '平面布置', '家具、走道和开门'],
    ['result', '家具灯具清单', '型号、数量和单价'],
    ['sun', '灯光', '亮度、色温和灯位'],
    ['scan', '天花综合', '灯、风口、喷淋对位'],
    ['ruler', '节点大样', '收口和交接怎么做'],
    ['image', '意向板', '氛围、颜色、参考图'],
    ['map', '现场量尺', '照片和尺寸变成现状图'],
  )},
  {board: '表达', name: '设计表达', icon: 'show', group: 2, note: '把成果说清楚。', things: things(
    ['diagram', '分析图', '体量、流线、功能'],
    ['book', '汇报册', '四套版式，能放映能打印'],
    ['cube', '模型展示页', '甲方自己转着看'],
    ['result', '作品集文稿', '长短几个版本'],
    ['image', '效果图', '锁住模型和角度再出'],
    ['scan', '短片', '沿着路线走一遍'],
  )},
  {board: '校审', name: '设计校审', icon: 'check', group: 2, note: '只指出问题，改不改由你定。', things: things(
    ['ruler', '核对面积', '图纸和任务书逐项比', 'area-check'],
    ['cad', '图纸目录', '图号、版次、漏发的'],
    ['talk', '批注汇总', 'PDF 批注变成清单'],
    ['quote', '查引用', '每个数能不能找到出处'],
    ['book', '查规范', '适用哪一条，是否现行'],
    ['coin', '看造价', '口径和漏项'],
    ['sun', '碳排放', '按工程量和因子算'],
    ['cases', '两版对比', '新旧图纸差在哪'],
    ['result', '对任务书', '方案有没有漏掉要求'],
  )},
  {board: '经营', name: '经营管理', icon: 'office', group: 3, note: '只有负责人能看，默认不给 GPT 看。', things: things(
    ['hist', '工时和盈亏', '每个项目花了多少人工'],
    ['coin', '合同和收款', '到哪个节点，该收多少'],
    ['user', '人员排期', '谁有空，谁排满了'],
    ['folder', '业绩库', '做过的项目和证明材料'],
    ['result', '每周小结', '各个项目这周的变化'],
    ['lock', 'AI 使用规定', '哪些资料不能发出去'],
  )},
];
