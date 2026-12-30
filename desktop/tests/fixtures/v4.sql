-- 第 1 步结束时（版本 4）的项目库，用当时的服务真实操作后导出，内容全部虚构。只用来测升级，以后不改。
PRAGMA foreign_keys=OFF;
BEGIN;
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (name <> ''),
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (name <> ''),
  module_id TEXT NOT NULL,
  type_id TEXT,
  definition TEXT NOT NULL CHECK (json_valid(definition)),
  parent_id TEXT REFERENCES projects (id),
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE project_inputs (
  project_id TEXT NOT NULL REFERENCES projects (id),
  conclusion TEXT NOT NULL,
  parent_id TEXT NOT NULL REFERENCES projects (id),
  PRIMARY KEY (project_id, conclusion)
) STRICT;
CREATE TABLE members (
  project_id TEXT NOT NULL REFERENCES projects (id),
  user_id TEXT NOT NULL REFERENCES users (id),
  role TEXT NOT NULL CHECK (role IN ('负责人', '成员', '只读')),
  PRIMARY KEY (project_id, user_id)
) STRICT;
CREATE TABLE files (
  sha256 TEXT PRIMARY KEY CHECK (length(sha256) = 64),
  size INTEGER NOT NULL CHECK (size >= 0)
) STRICT;
CREATE TABLE materials (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  latest INTEGER NOT NULL CHECK (latest >= 1)
) STRICT;
CREATE TABLE material_versions (
  material_id TEXT NOT NULL REFERENCES materials (id),
  version INTEGER NOT NULL CHECK (version >= 1),
  sha256 TEXT NOT NULL REFERENCES files (sha256),
  name TEXT NOT NULL,
  rel_path TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (material_id, version)
) STRICT;
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  step_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'todo'
    CHECK (status IN ('todo', 'running', 'waiting', 'paused', 'submitted', 'returned')),
  submitted_version INTEGER,
  returned_reason TEXT,
  UNIQUE (project_id, step_id),
  FOREIGN KEY (id, submitted_version) REFERENCES result_versions (task_id, version)
) STRICT;
CREATE TABLE authorizations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  step_ids TEXT NOT NULL CHECK (json_valid(step_ids)),
  material_ids TEXT NOT NULL CHECK (json_valid(material_ids)),
  waived TEXT NOT NULL CHECK (json_valid(waived)),
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  task_id TEXT REFERENCES tasks (id),
  point_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('work', 'review')),
  authorization_id TEXT REFERENCES authorizations (id),
  basis TEXT NOT NULL CHECK (json_valid(basis)), -- 做包记依据，复核记读到的卡片摘要
  user_id TEXT NOT NULL REFERENCES users (id),
  started_at TEXT NOT NULL,
  ended_at TEXT,
  end_reason TEXT,
  token_no INTEGER NOT NULL DEFAULT 0 CHECK (token_no >= 0), -- 这一轮发过几次凭证，只有最后一次的有效
  CHECK (kind <> 'work' OR (task_id IS NOT NULL AND authorization_id IS NOT NULL)),
  CHECK (kind <> 'review' OR point_id IS NOT NULL),
  CHECK (end_reason IS NULL OR ended_at IS NOT NULL)
) STRICT;
CREATE TABLE claims (
  task_id TEXT PRIMARY KEY REFERENCES tasks (id),
  run_id TEXT NOT NULL REFERENCES runs (id),
  user_id TEXT NOT NULL REFERENCES users (id),
  expires_at TEXT NOT NULL
) STRICT;
CREATE TABLE result_versions (
  task_id TEXT NOT NULL REFERENCES tasks (id),
  version INTEGER NOT NULL CHECK (version >= 1),
  run_id TEXT REFERENCES runs (id),
  origin TEXT NOT NULL CHECK (origin IN ('gpt', 'user', 'external')),
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  basis TEXT NOT NULL CHECK (json_valid(basis)),
  waived TEXT NOT NULL CHECK (json_valid(waived)), -- 做这一版时写明跳过的，以后的授权改不了它
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (task_id, version),
  CHECK (origin <> 'gpt' OR run_id IS NOT NULL)
) STRICT;
CREATE TABLE basis_acks (
  task_id TEXT NOT NULL,
  result_version INTEGER NOT NULL,
  ref_key TEXT NOT NULL,
  digest TEXT NOT NULL,
  note TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (task_id, result_version, ref_key, digest),
  FOREIGN KEY (task_id, result_version) REFERENCES result_versions (task_id, version)
) STRICT;
CREATE TABLE step_drops (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks (id),
  version INTEGER NOT NULL CHECK (version >= 0), -- 写明不做时的最新一版，没有成果是 0；以后又存了新的，就不算不做了
  reason TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE run_notes (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs (id),
  task_id TEXT REFERENCES tasks (id),
  kind TEXT NOT NULL CHECK (kind IN ('progress', 'deviation', 'submission', 'review')),
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL,
  CHECK (kind = 'review' OR task_id IS NOT NULL)
) STRICT;
CREATE TABLE questions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  task_id TEXT NOT NULL REFERENCES tasks (id),
  run_id TEXT NOT NULL REFERENCES runs (id),
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  created_at TEXT NOT NULL,
  closed_at TEXT -- 没回答就不用再答了：问它的那一轮不算数了，或者这一步不做了
) STRICT;
CREATE TABLE answer_versions (
  question_id TEXT NOT NULL REFERENCES questions (id),
  version INTEGER NOT NULL CHECK (version >= 1),
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (question_id, version)
) STRICT;
CREATE TABLE confirmations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id),
  point_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  items TEXT NOT NULL CHECK (json_valid(items)),
  status TEXT NOT NULL CHECK (status IN ('open', 'confirmed', 'returned', 'outdated', 'withdrawn')),
  requested_by TEXT NOT NULL REFERENCES users (id),
  requested_at TEXT NOT NULL,
  review_id TEXT REFERENCES run_notes (id), -- 决定时看到的那次复核
  open_items TEXT CHECK (json_valid(open_items)), -- 决定时卡上还没销掉的事
  decided_by TEXT REFERENCES users (id),
  decided_name TEXT,
  decided_at TEXT,
  reason TEXT,
  withdrawn_by TEXT REFERENCES users (id),
  withdrawn_at TEXT,
  withdrawn_reason TEXT,
  CHECK (status IN ('open', 'outdated')
    OR (decided_by IS NOT NULL AND decided_name IS NOT NULL AND decided_at IS NOT NULL)),
  CHECK (status <> 'returned' OR reason IS NOT NULL),
  CHECK (status <> 'withdrawn'
    OR (withdrawn_by IS NOT NULL AND withdrawn_at IS NOT NULL AND withdrawn_reason IS NOT NULL))
) STRICT;
CREATE TABLE mainline_versions (
  project_id TEXT NOT NULL REFERENCES projects (id),
  version INTEGER NOT NULL CHECK (version >= 1),
  columns TEXT NOT NULL CHECK (json_valid(columns)),
  confirmation_id TEXT NOT NULL REFERENCES confirmations (id),
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, version)
) STRICT;
CREATE TABLE requests (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  method TEXT NOT NULL,
  input_sha256 TEXT NOT NULL,
  response TEXT NOT NULL CHECK (json_valid(response)),
  created_at TEXT NOT NULL
) STRICT;
INSERT INTO users VALUES ('a83ca637-fcad-495a-9ff6-d3033863f6da', '赵甲', '2026-01-05T01:00:00.000Z');
INSERT INTO users VALUES ('b915a2a8-6f06-4d8f-8751-c2251539262c', '钱乙', '2026-01-05T01:01:00.000Z');
INSERT INTO users VALUES ('6a3fb2b2-c24a-4e3a-bfaf-16bd7da8dbd8', '孙丙', '2026-01-05T01:02:00.000Z');
INSERT INTO users VALUES ('71a69da2-59de-4386-904b-453ac60dd7c9', '李丁', '2026-01-05T01:03:00.000Z');
INSERT INTO projects VALUES ('b9072873-1713-464f-b4d3-93d7f91e43e7', '河边小学', 'k-test', NULL, '{"format":1,"id":"k-test","name":"测试模块","kind":"流程","chapters":[{"id":"甲","title":"甲章"},{"id":"乙","title":"乙章"}],"steps":[{"id":"T1","title":"收集","segment":"甲","chapter":"甲","required":true,"tier":"常规","online":false,"after":[],"inputs":{"from_parent":true,"materials":[],"tables":[],"conclusions":[]},"concludes":[],"checklist":["有依据"],"output":{"tables":{"清单":["名称","数量"]}},"tools":["get_work_card","list_materials","search_materials","read_pages","view_page","save_progress","save_draft","ask_user","submit_package","report_deviation"],"method":[{"skill":"test-skill","file":"SKILL.md","headings":["收集"]}]},{"id":"T2","title":"判断","segment":"甲","chapter":"甲","required":true,"tier":"常规","online":false,"after":["T1"],"inputs":{"from_parent":false,"materials":[],"tables":["清单"],"conclusions":[]},"concludes":["甲.1"],"checklist":["有依据"],"output":{"tables":{}},"tools":["get_work_card","list_materials","search_materials","read_pages","view_page","save_progress","save_draft","ask_user","submit_package","report_deviation"],"method":[{"skill":"test-skill","file":"SKILL.md","headings":["判断"]}]},{"id":"T3","title":"任务","segment":"甲","chapter":"甲","required":true,"tier":"常规","online":false,"after":["T2"],"inputs":{"from_parent":false,"materials":[],"tables":[],"conclusions":[{"id":"甲.1","state":"已交回"}]},"concludes":["甲.2"],"checklist":["有依据"],"output":{"tables":{}},"tools":["get_work_card","list_materials","search_materials","read_pages","view_page","save_progress","save_draft","ask_user","submit_package","report_deviation"],"method":[{"skill":"test-skill","file":"SKILL.md","headings":["判断"]}]},{"id":"T4","title":"补充","segment":"乙","chapter":"乙","required":false,"tier":"常规","online":false,"after":["T3"],"inputs":{"from_parent":false,"materials":[],"tables":[],"conclusions":[{"id":"甲.2","state":"已确认"}]},"concludes":[],"checklist":["有依据"],"output":{"tables":{}},"tools":["get_work_card","list_materials","search_materials","read_pages","view_page","save_progress","save_draft","ask_user","submit_package","report_deviation"],"method":[{"skill":"test-skill","file":"SKILL.md","headings":["收尾"]}]},{"id":"T5","title":"收尾","segment":"乙","chapter":"乙","required":true,"tier":"常规","online":false,"after":["T3","T4"],"inputs":{"from_parent":false,"materials":[],"tables":[],"conclusions":[{"id":"甲.2","state":"已确认"}]},"concludes":["乙.1"],"checklist":["有依据"],"output":{"tables":{}},"tools":["get_work_card","list_materials","search_materials","read_pages","view_page","save_progress","save_draft","ask_user","submit_package","report_deviation"],"method":[{"skill":"test-skill","file":"SKILL.md","headings":["收尾"]}]}],"confirm_points":[{"id":"P1","title":"确认判断","conclusions":["甲.1"],"mainline":{"甲.1":["1"]}},{"id":"P2","title":"确认任务","conclusions":["甲.2"],"mainline":{"甲.2":["2"]}},{"id":"P3","title":"确认收尾","conclusions":["乙.1"],"mainline":{}}],"type_id":null}', NULL, 'a83ca637-fcad-495a-9ff6-d3033863f6da', '2026-01-05T01:04:00.000Z');
INSERT INTO members VALUES ('b9072873-1713-464f-b4d3-93d7f91e43e7', 'a83ca637-fcad-495a-9ff6-d3033863f6da', '负责人');
INSERT INTO members VALUES ('b9072873-1713-464f-b4d3-93d7f91e43e7', 'b915a2a8-6f06-4d8f-8751-c2251539262c', '成员');
INSERT INTO members VALUES ('b9072873-1713-464f-b4d3-93d7f91e43e7', '6a3fb2b2-c24a-4e3a-bfaf-16bd7da8dbd8', '只读');
INSERT INTO files VALUES ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 1200);
INSERT INTO files VALUES ('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 1300);
INSERT INTO files VALUES ('cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc', 800);
INSERT INTO materials VALUES ('b09ffc44-57a5-47e3-8c7d-972cfe3da0e8', 'b9072873-1713-464f-b4d3-93d7f91e43e7', 0, 2);
INSERT INTO materials VALUES ('fae9ccfe-3dc6-44fb-9a2a-78c0d067a311', 'b9072873-1713-464f-b4d3-93d7f91e43e7', 1, 1);
INSERT INTO material_versions VALUES ('b09ffc44-57a5-47e3-8c7d-972cfe3da0e8', 1, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '规划条件.pdf', '项目资料/规划条件.pdf', 'b915a2a8-6f06-4d8f-8751-c2251539262c', '2026-01-05T01:07:00.000Z');
INSERT INTO material_versions VALUES ('b09ffc44-57a5-47e3-8c7d-972cfe3da0e8', 2, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', '规划条件.pdf', '项目资料/规划条件.pdf', 'b915a2a8-6f06-4d8f-8751-c2251539262c', '2026-01-05T01:08:00.000Z');
INSERT INTO material_versions VALUES ('fae9ccfe-3dc6-44fb-9a2a-78c0d067a311', 1, 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc', '内部报价.xlsx', '项目资料/内部报价.xlsx', 'b915a2a8-6f06-4d8f-8751-c2251539262c', '2026-01-05T01:09:00.000Z');
INSERT INTO tasks VALUES ('e503da65-e740-47d6-862d-ac25e67c3e9c', 'b9072873-1713-464f-b4d3-93d7f91e43e7', 'T1', 'submitted', 1, NULL);
INSERT INTO tasks VALUES ('919f5231-b402-4c76-b6e9-037de3dfe6fe', 'b9072873-1713-464f-b4d3-93d7f91e43e7', 'T2', 'submitted', 1, NULL);
INSERT INTO tasks VALUES ('cad951b2-6316-4cd2-9f42-beb52dca9a6e', 'b9072873-1713-464f-b4d3-93d7f91e43e7', 'T3', 'returned', NULL, '缺面积');
INSERT INTO tasks VALUES ('a297f329-6c0a-472a-b44e-3474dfea273c', 'b9072873-1713-464f-b4d3-93d7f91e43e7', 'T4', 'todo', NULL, NULL);
INSERT INTO tasks VALUES ('c5eade00-e1a6-4125-b8b0-2df4f46f31ea', 'b9072873-1713-464f-b4d3-93d7f91e43e7', 'T5', 'todo', NULL, NULL);
INSERT INTO authorizations VALUES ('75e85f15-501b-4bbe-89e3-5ad134012f55', 'b9072873-1713-464f-b4d3-93d7f91e43e7', '["T1"]', '["b09ffc44-57a5-47e3-8c7d-972cfe3da0e8","fae9ccfe-3dc6-44fb-9a2a-78c0d067a311"]', '[]', 'a83ca637-fcad-495a-9ff6-d3033863f6da', '2026-01-05T01:11:00.000Z');
INSERT INTO authorizations VALUES ('14c9f901-5bb8-44d0-9a13-3839e1a1bdb7', 'b9072873-1713-464f-b4d3-93d7f91e43e7', '["T4"]', '[]', '["T3","甲.2"]', 'a83ca637-fcad-495a-9ff6-d3033863f6da', '2026-01-05T01:43:00.000Z');
INSERT INTO runs VALUES ('81cec50e-f18b-4803-a95b-bced955eb8a6', 'b9072873-1713-464f-b4d3-93d7f91e43e7', 'e503da65-e740-47d6-862d-ac25e67c3e9c', NULL, 'work', '75e85f15-501b-4bbe-89e3-5ad134012f55', '[{"kind":"material","id":"b09ffc44-57a5-47e3-8c7d-972cfe3da0e8","project_id":"b9072873-1713-464f-b4d3-93d7f91e43e7","version":2,"digest":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"},{"kind":"answer","id":"1082f8af-3d7e-43de-a980-ac8e4287f470","project_id":"b9072873-1713-464f-b4d3-93d7f91e43e7","version":2,"digest":"3b4621b60fdb9a6b7fe8bb465fc39c0b3b47245313b7c644f8579e27fa8e8c03"}]', 'b915a2a8-6f06-4d8f-8751-c2251539262c', '2026-01-05T01:12:00.000Z', '2026-01-05T01:29:00.000Z', '已交回', 1);
INSERT INTO runs VALUES ('86377795-9fc8-4a8d-9299-cb346c50e02d', 'b9072873-1713-464f-b4d3-93d7f91e43e7', '919f5231-b402-4c76-b6e9-037de3dfe6fe', 'P1', 'review', NULL, '{"fingerprint":"a602e973aa0dce9854d8928b78a5fec06a0c2d3769c108177789fbf09a4e12b2"}', 'b915a2a8-6f06-4d8f-8751-c2251539262c', '2026-01-05T01:31:00.000Z', '2026-01-05T01:36:00.000Z', '复核完了', 1);
INSERT INTO runs VALUES ('ac5204cd-32ee-4d89-9ac9-4ea4e4997bf8', 'b9072873-1713-464f-b4d3-93d7f91e43e7', 'a297f329-6c0a-472a-b44e-3474dfea273c', NULL, 'work', '14c9f901-5bb8-44d0-9a13-3839e1a1bdb7', '[{"kind":"answer","id":"1082f8af-3d7e-43de-a980-ac8e4287f470","project_id":"b9072873-1713-464f-b4d3-93d7f91e43e7","version":2,"digest":"3b4621b60fdb9a6b7fe8bb465fc39c0b3b47245313b7c644f8579e27fa8e8c03"}]', 'b915a2a8-6f06-4d8f-8751-c2251539262c', '2026-01-05T01:44:00.000Z', '2026-01-05T01:45:00.000Z', '先停一下', 0);
INSERT INTO result_versions VALUES ('e503da65-e740-47d6-862d-ac25e67c3e9c', 1, '81cec50e-f18b-4803-a95b-bced955eb8a6', 'gpt', '{"title":"成果","narrative":"正文","facts":[{"text":"一条事实","source":{"material_id":"b09ffc44-57a5-47e3-8c7d-972cfe3da0e8","page":1,"grade":"A"},"mark":"●"},{"text":"一条事实","source":{"question_id":"1082f8af-3d7e-43de-a980-ac8e4287f470"},"mark":"●"}],"assumptions":[],"questions":[],"actions":[],"data":{"tables":{"清单":{"columns":["名称","数量"],"rows":[{"cells":{"名称":"桌子","数量":2}}]}}}}', '[{"kind":"material","id":"b09ffc44-57a5-47e3-8c7d-972cfe3da0e8","project_id":"b9072873-1713-464f-b4d3-93d7f91e43e7","version":2,"digest":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"},{"kind":"answer","id":"1082f8af-3d7e-43de-a980-ac8e4287f470","project_id":"b9072873-1713-464f-b4d3-93d7f91e43e7","version":2,"digest":"3b4621b60fdb9a6b7fe8bb465fc39c0b3b47245313b7c644f8579e27fa8e8c03"}]', '[]', 'b915a2a8-6f06-4d8f-8751-c2251539262c', '2026-01-05T01:27:00.000Z');
INSERT INTO result_versions VALUES ('919f5231-b402-4c76-b6e9-037de3dfe6fe', 1, NULL, 'user', '{"title":"成果","narrative":"正文","facts":[],"assumptions":[],"questions":[],"actions":[],"conclusions":{"甲.1":{"summary":"第一稿","mainline":{"1":"判断：第一稿"}}}}', '[{"kind":"result","id":"e503da65-e740-47d6-862d-ac25e67c3e9c","project_id":"b9072873-1713-464f-b4d3-93d7f91e43e7","version":1,"digest":"266baa8be3a230393d909d0f29f662c627b1d67285d3bc753f8affd8de557fd9"}]', '[]', 'b915a2a8-6f06-4d8f-8751-c2251539262c', '2026-01-05T01:30:00.000Z');
INSERT INTO result_versions VALUES ('cad951b2-6316-4cd2-9f42-beb52dca9a6e', 1, NULL, 'external', '{"title":"成果","narrative":"正文","facts":[],"assumptions":[],"questions":[],"actions":[],"conclusions":{"甲.2":{"summary":"第一稿","mainline":{"2":"任务：第一稿"}}}}', '[{"kind":"conclusion","id":"甲.1","project_id":"b9072873-1713-464f-b4d3-93d7f91e43e7","version":1,"digest":"b82d70d99abb448b43d421414eebc31e1710d076d66a508021df82ed1c569f57"}]', '[]', 'b915a2a8-6f06-4d8f-8751-c2251539262c', '2026-01-05T01:40:00.000Z');
INSERT INTO step_drops VALUES ('fea07e70-eb13-431d-8c90-d7e7ecef11f0', 'a297f329-6c0a-472a-b44e-3474dfea273c', 0, '甲方说不用做', 'a83ca637-fcad-495a-9ff6-d3033863f6da', '2026-01-05T01:46:00.000Z');
INSERT INTO run_notes VALUES ('721e0b64-1eed-4f99-b190-a4e705abbd77', '81cec50e-f18b-4803-a95b-bced955eb8a6', 'e503da65-e740-47d6-862d-ac25e67c3e9c', 'progress', '{"done":["看完规划条件"],"next":"列清单","blockers":[]}', 'b915a2a8-6f06-4d8f-8751-c2251539262c', '2026-01-05T01:17:00.000Z');
INSERT INTO run_notes VALUES ('5c76a78e-2951-48df-b1f7-ec82dd8dbd1a', '81cec50e-f18b-4803-a95b-bced955eb8a6', 'e503da65-e740-47d6-862d-ac25e67c3e9c', 'deviation', '{"what":"没有数量","why":"资料里没写"}', 'b915a2a8-6f06-4d8f-8751-c2251539262c', '2026-01-05T01:19:00.000Z');
INSERT INTO run_notes VALUES ('adc96fb7-5f57-41db-a106-3dd607aeec85', '81cec50e-f18b-4803-a95b-bced955eb8a6', 'e503da65-e740-47d6-862d-ac25e67c3e9c', 'submission', '{"version":1,"answers":[{"item":"有依据","ok":true,"note":"规划条件第 1 页"}]}', 'b915a2a8-6f06-4d8f-8751-c2251539262c', '2026-01-05T01:29:00.000Z');
INSERT INTO run_notes VALUES ('ca74e465-57a8-4ee0-8514-85329d51ff3d', '86377795-9fc8-4a8d-9299-cb346c50e02d', NULL, 'review', '{"fingerprint":"a602e973aa0dce9854d8928b78a5fec06a0c2d3769c108177789fbf09a4e12b2","items":[{"severity":"提醒","text":"面积再核一遍","step_id":"T2"}]}', 'b915a2a8-6f06-4d8f-8751-c2251539262c', '2026-01-05T01:36:00.000Z');
INSERT INTO questions VALUES ('1082f8af-3d7e-43de-a980-ac8e4287f470', 'b9072873-1713-464f-b4d3-93d7f91e43e7', 'e503da65-e740-47d6-862d-ac25e67c3e9c', '81cec50e-f18b-4803-a95b-bced955eb8a6', '{"question":"做几层？","options":["两层","三层"],"affects":"清单"}', '2026-01-05T01:21:00.000Z', NULL);
INSERT INTO answer_versions VALUES ('1082f8af-3d7e-43de-a980-ac8e4287f470', 1, '{"answer":"两层"}', 'b915a2a8-6f06-4d8f-8751-c2251539262c', '2026-01-05T01:22:00.000Z');
INSERT INTO answer_versions VALUES ('1082f8af-3d7e-43de-a980-ac8e4287f470', 2, '{"answer":"三层"}', 'a83ca637-fcad-495a-9ff6-d3033863f6da', '2026-01-05T01:23:00.000Z');
INSERT INTO confirmations VALUES ('feabe26e-eeeb-4c1a-8e72-792a9b9ea01d', 'b9072873-1713-464f-b4d3-93d7f91e43e7', 'P1', 'a602e973aa0dce9854d8928b78a5fec06a0c2d3769c108177789fbf09a4e12b2', '[{"conclusion":"甲.1","step_id":"T2","task_id":"919f5231-b402-4c76-b6e9-037de3dfe6fe","version":1}]', 'confirmed', 'b915a2a8-6f06-4d8f-8751-c2251539262c', '2026-01-05T01:37:00.000Z', 'ca74e465-57a8-4ee0-8514-85329d51ff3d', '[]', 'a83ca637-fcad-495a-9ff6-d3033863f6da', '赵甲', '2026-01-05T01:39:00.000Z', NULL, NULL, NULL, NULL);
INSERT INTO confirmations VALUES ('a584083a-15e2-41cb-86d3-1ba2c0476600', 'b9072873-1713-464f-b4d3-93d7f91e43e7', 'P2', '17ad99a450b4cf52681c6f9cd010c775758051ebe82dd6cd96b8cd8522527534', '[{"conclusion":"甲.2","step_id":"T3","task_id":"cad951b2-6316-4cd2-9f42-beb52dca9a6e","version":1}]', 'returned', 'b915a2a8-6f06-4d8f-8751-c2251539262c', '2026-01-05T01:41:00.000Z', NULL, '[]', 'a83ca637-fcad-495a-9ff6-d3033863f6da', '赵甲', '2026-01-05T01:42:00.000Z', '缺面积', NULL, NULL, NULL);
INSERT INTO mainline_versions VALUES ('b9072873-1713-464f-b4d3-93d7f91e43e7', 1, '{"1":{"text":"判断：第一稿","conclusion":"甲.1","confirmation_id":"feabe26e-eeeb-4c1a-8e72-792a9b9ea01d"}}', 'feabe26e-eeeb-4c1a-8e72-792a9b9ea01d', 'a83ca637-fcad-495a-9ff6-d3033863f6da', '2026-01-05T01:39:00.000Z');
INSERT INTO requests VALUES ('bfa2c0f0-9b3e-4c3c-b414-786e21dc06a2', 'a83ca637-fcad-495a-9ff6-d3033863f6da', 'createProject', '8347d3eb865417b4a90ec4026fbad9a3dfd77eafe56d6d20632d587c8a8abac6', '{"project_id":"b9072873-1713-464f-b4d3-93d7f91e43e7"}', '2026-01-05T01:04:00.000Z');
INSERT INTO requests VALUES ('a2e1fc6f-7393-443d-9c71-1338b4522c9c', 'a83ca637-fcad-495a-9ff6-d3033863f6da', 'setMember', '7b9e3f5e328d2ff564d6a29b6f91a44ffd27207e3398adc1cfd4b09202d5133e', 'null', '2026-01-05T01:05:00.000Z');
INSERT INTO requests VALUES ('f510c2fe-ddfb-4e6e-a516-c9aa9ddf5470', 'a83ca637-fcad-495a-9ff6-d3033863f6da', 'setMember', '019d6c10d7369ada10fb5686f1ebe41823ead3d4d9b4a21660e20c95781f7b89', 'null', '2026-01-05T01:06:00.000Z');
INSERT INTO requests VALUES ('5a1dabec-4bbe-4a50-b4db-871f204a8e15', 'b915a2a8-6f06-4d8f-8751-c2251539262c', 'registerMaterial', '2b5796d8d33364481787563d8fcdd2ece9ec5414a1f8bf943cd57aeb16962b93', '{"material_id":"b09ffc44-57a5-47e3-8c7d-972cfe3da0e8","version":1,"duplicate":false}', '2026-01-05T01:07:00.000Z');
INSERT INTO requests VALUES ('b41df85d-c15b-4b1f-be0e-047d2bd187da', 'b915a2a8-6f06-4d8f-8751-c2251539262c', 'registerMaterial', 'dd5e5fc9cef65b2c29ee83d82f9ce81ba9473eb01924d9121ad78b63ab25700f', '{"material_id":"b09ffc44-57a5-47e3-8c7d-972cfe3da0e8","version":2,"duplicate":false}', '2026-01-05T01:08:00.000Z');
INSERT INTO requests VALUES ('53935b24-2ee3-4bba-9610-5ad46d787088', 'b915a2a8-6f06-4d8f-8751-c2251539262c', 'registerMaterial', 'e05e5b23091552bf063bf6ce6c9672776c95e5687da7617b1805f1a00b96b691', '{"material_id":"fae9ccfe-3dc6-44fb-9a2a-78c0d067a311","version":1,"duplicate":false}', '2026-01-05T01:09:00.000Z');
INSERT INTO requests VALUES ('b20ef34c-3772-4d31-9ab9-0437c360d1d4', 'a83ca637-fcad-495a-9ff6-d3033863f6da', 'setMaterialHidden', '4b9aa6071c8d0014411c3769042ab5e7e1c3a3ff65ce13b9d308e4d00e9c2a41', 'null', '2026-01-05T01:10:00.000Z');
INSERT INTO requests VALUES ('62dc8d99-5cc4-40a8-891a-c3df82277024', 'a83ca637-fcad-495a-9ff6-d3033863f6da', 'authorizeWork', '3ec4151822e38f43448c1fd47019a190df6ae35ae62a13d4c8bd516c4b174f97', '{"authorization_id":"75e85f15-501b-4bbe-89e3-5ad134012f55"}', '2026-01-05T01:11:00.000Z');
INSERT INTO requests VALUES ('a96b353f-1419-49b6-97a7-b610773f2823', 'b915a2a8-6f06-4d8f-8751-c2251539262c', 'startRun', '6ac0fa187220789a4bf7d893cff3c805000a1af2732d62a3ec7d483d2692d6ee', '{"run_id":"81cec50e-f18b-4803-a95b-bced955eb8a6","task_id":"e503da65-e740-47d6-862d-ac25e67c3e9c","expires_at":"2026-01-05T01:27:00.000Z"}', '2026-01-05T01:12:00.000Z');
INSERT INTO requests VALUES ('261bb138-88bc-4983-8797-21e99cb31b76', '81cec50e-f18b-4803-a95b-bced955eb8a6', 'gpt.save_progress', '6b1bc9a9a0a3a653c8b82b522b493c0d0d294b34471ce4526a09cb4a83b46b03', 'null', '2026-01-05T01:17:00.000Z');
INSERT INTO requests VALUES ('1b380050-d7d5-433f-a40e-2eea606a2da2', '81cec50e-f18b-4803-a95b-bced955eb8a6', 'gpt.report_deviation', 'ed5beed11bfc38d7428a201bf8eb19d7765f6071d96cc550bd00fb142df42906', 'null', '2026-01-05T01:19:00.000Z');
INSERT INTO requests VALUES ('2bc446e9-2bf2-4769-afbf-ab3918631046', '81cec50e-f18b-4803-a95b-bced955eb8a6', 'gpt.ask_user', 'd09f837a401cb2271399c2743d9c5c3a8b1089b71d62ce7cba23d5a2e472331a', '{"question_id":"1082f8af-3d7e-43de-a980-ac8e4287f470"}', '2026-01-05T01:21:00.000Z');
INSERT INTO requests VALUES ('7f640332-9c84-4529-9e2c-5cbdf983710c', 'b915a2a8-6f06-4d8f-8751-c2251539262c', 'answerQuestion', '58d56af29ddbe107da368444d1db3d0c4226ee7093bc09cacc056d17af616b91', '{"version":1}', '2026-01-05T01:22:00.000Z');
INSERT INTO requests VALUES ('417d6e0d-ee91-46ca-858e-69f876c3aa1c', 'a83ca637-fcad-495a-9ff6-d3033863f6da', 'answerQuestion', 'eb2bb440103dc4810f1f79cc3406471fefcb43f368e4bbeb838ddfc1e5951425', '{"version":2}', '2026-01-05T01:23:00.000Z');
INSERT INTO requests VALUES ('e63e1678-6440-4801-8b45-f53653bee3d8', '81cec50e-f18b-4803-a95b-bced955eb8a6', 'gpt.save_draft', '36f48b51db340f59896634e3225b51e81b66ad913314ce6f55d1c42f678cf715', '{"version":1}', '2026-01-05T01:27:00.000Z');
INSERT INTO requests VALUES ('1442ed3f-e291-4b95-8a73-c80e75bbfb27', '81cec50e-f18b-4803-a95b-bced955eb8a6', 'gpt.submit_package', 'd06d789ce5a9a4e1bcc6ead6a8fbf4ffc96d02b9136c5efa6112873ef9e37228', '{"version":1}', '2026-01-05T01:29:00.000Z');
INSERT INTO requests VALUES ('5ca3b881-7743-40cc-93ea-71c87a06d191', 'b915a2a8-6f06-4d8f-8751-c2251539262c', 'saveUserResult', '56d0e6e9670176a29d70116863cd35ca8cb9396798a372da9bd4260ef6c16852', '{"version":1}', '2026-01-05T01:30:00.000Z');
INSERT INTO requests VALUES ('19019f2a-c803-4ec3-bb5f-bf0f867d70b5', 'b915a2a8-6f06-4d8f-8751-c2251539262c', 'startReview', 'db1b0316b18f5edfb8d32bcbf8dfb07ae55810906d6c74c09fce85e99e73aa04', '{"run_id":"86377795-9fc8-4a8d-9299-cb346c50e02d","expires_at":"2026-01-05T01:46:00.000Z"}', '2026-01-05T01:31:00.000Z');
INSERT INTO requests VALUES ('2bc08fed-35f4-42f7-9ad3-9aff1df8a507', '86377795-9fc8-4a8d-9299-cb346c50e02d', 'gpt.save_review', 'c66f689de5b0d3d75a0e51402c2e49f470a26d77306a4ddd3416845cb19b4ca4', 'null', '2026-01-05T01:36:00.000Z');
INSERT INTO requests VALUES ('be399b3a-e124-4c86-9d75-0115e3c18f7f', 'b915a2a8-6f06-4d8f-8751-c2251539262c', 'requestConfirmation', 'c031654e5310c7b96ece6d85661f3a2d22282cd838e28689cbe129a232f01d4c', '{"confirmation_id":"feabe26e-eeeb-4c1a-8e72-792a9b9ea01d"}', '2026-01-05T01:37:00.000Z');
INSERT INTO requests VALUES ('a342584b-1a21-4815-963d-f814f76afd00', 'a83ca637-fcad-495a-9ff6-d3033863f6da', 'confirm', '35360ac60642e0df0f6b9535e5f4a0b7c79d9f6a59770021d7b74c134417db55', '{"mainline_version":1}', '2026-01-05T01:39:00.000Z');
INSERT INTO requests VALUES ('fbc158d7-e939-431e-b953-52f88e1dc0af', 'b915a2a8-6f06-4d8f-8751-c2251539262c', 'saveUserResult', 'bec603d69845ac3203ed9777b1c438c9199bf1f296de8c807d1eb32443225c11', '{"version":1}', '2026-01-05T01:40:00.000Z');
INSERT INTO requests VALUES ('96487f80-6cbd-4099-a083-6def0a0d3bb4', 'b915a2a8-6f06-4d8f-8751-c2251539262c', 'requestConfirmation', 'd61060a32b754d7e3e8b073f0fc3412ce62246287a061f34cb0d62cb186ae4da', '{"confirmation_id":"a584083a-15e2-41cb-86d3-1ba2c0476600"}', '2026-01-05T01:41:00.000Z');
INSERT INTO requests VALUES ('326862da-d19d-48fb-900b-5c5f1f4c8dca', 'a83ca637-fcad-495a-9ff6-d3033863f6da', 'returnConfirmation', '23c25e39a937ac6fa16d6447ea43de75c5743354186cf4e3574e458d313b9135', 'null', '2026-01-05T01:42:00.000Z');
INSERT INTO requests VALUES ('12b03196-f0dd-4f78-a09b-1b9d385d61cd', 'a83ca637-fcad-495a-9ff6-d3033863f6da', 'authorizeWork', 'f756117dbbc2a8fc002230f7f21ed8f5fcad0790c80d9e5d262470c35a2287f7', '{"authorization_id":"14c9f901-5bb8-44d0-9a13-3839e1a1bdb7"}', '2026-01-05T01:43:00.000Z');
INSERT INTO requests VALUES ('e253fe62-5a03-419f-95d8-84f725db5aab', 'b915a2a8-6f06-4d8f-8751-c2251539262c', 'startRun', '94e57b9de94a6222dfaf9a852ebcc88c3cf712453b0cdafeaf8ce90c8cd32fae', '{"run_id":"ac5204cd-32ee-4d89-9ac9-4ea4e4997bf8","task_id":"a297f329-6c0a-472a-b44e-3474dfea273c","expires_at":"2026-01-05T01:59:00.000Z"}', '2026-01-05T01:44:00.000Z');
INSERT INTO requests VALUES ('58efd86b-9de3-4618-a3ed-bb830a2a1cc4', 'b915a2a8-6f06-4d8f-8751-c2251539262c', 'stopRun', 'c385f9d366bc7e48ed9be5b596437ec9af5082a8555cf2a771dd9b176174b4f7', 'null', '2026-01-05T01:45:00.000Z');
INSERT INTO requests VALUES ('15978c4b-f7ff-41a3-a01c-7ca420c92cfa', 'a83ca637-fcad-495a-9ff6-d3033863f6da', 'dropStep', '3cdfc7abcc181e6d0091d401bcadcd952ecfe30da21be83e0783fc82149ee4c8', 'null', '2026-01-05T01:46:00.000Z');
CREATE TRIGGER material_versions_no_update BEFORE UPDATE ON material_versions
BEGIN SELECT RAISE(ABORT, '只能加新版'); END;
CREATE TRIGGER material_versions_no_delete BEFORE DELETE ON material_versions
BEGIN SELECT RAISE(ABORT, '只能加新版'); END;
CREATE TRIGGER result_versions_no_update BEFORE UPDATE ON result_versions
BEGIN SELECT RAISE(ABORT, '只能加新版'); END;
CREATE TRIGGER result_versions_no_delete BEFORE DELETE ON result_versions
BEGIN SELECT RAISE(ABORT, '只能加新版'); END;
CREATE TRIGGER basis_acks_no_update BEFORE UPDATE ON basis_acks
BEGIN SELECT RAISE(ABORT, '只能加新版'); END;
CREATE TRIGGER basis_acks_no_delete BEFORE DELETE ON basis_acks
BEGIN SELECT RAISE(ABORT, '只能加新版'); END;
CREATE TRIGGER run_notes_no_update BEFORE UPDATE ON run_notes
BEGIN SELECT RAISE(ABORT, '只能加新版'); END;
CREATE TRIGGER run_notes_no_delete BEFORE DELETE ON run_notes
BEGIN SELECT RAISE(ABORT, '只能加新版'); END;
CREATE TRIGGER answer_versions_no_update BEFORE UPDATE ON answer_versions
BEGIN SELECT RAISE(ABORT, '只能加新版'); END;
CREATE TRIGGER answer_versions_no_delete BEFORE DELETE ON answer_versions
BEGIN SELECT RAISE(ABORT, '只能加新版'); END;
CREATE TRIGGER mainline_versions_no_update BEFORE UPDATE ON mainline_versions
BEGIN SELECT RAISE(ABORT, '只能加新版'); END;
CREATE TRIGGER mainline_versions_no_delete BEFORE DELETE ON mainline_versions
BEGIN SELECT RAISE(ABORT, '只能加新版'); END;
CREATE TRIGGER step_drops_no_update BEFORE UPDATE ON step_drops
BEGIN SELECT RAISE(ABORT, '只能加新版'); END;
CREATE TRIGGER step_drops_no_delete BEFORE DELETE ON step_drops
BEGIN SELECT RAISE(ABORT, '只能加新版'); END;
PRAGMA application_id=1262572099;
PRAGMA user_version=4;
COMMIT;
