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
INSERT INTO users VALUES ('ccc0872b-a555-426b-aa73-0fd53dbf307d', '赵甲', '2026-01-05T01:00:00.000Z');
INSERT INTO users VALUES ('3029232c-c539-4ab0-ade3-d3ac50015d4e', '钱乙', '2026-01-05T01:01:00.000Z');
INSERT INTO users VALUES ('d7d1d517-e127-4293-a0c4-c85198fe5196', '孙丙', '2026-01-05T01:02:00.000Z');
INSERT INTO users VALUES ('07cfca97-3088-43df-8726-09f34c440524', '李丁', '2026-01-05T01:03:00.000Z');
INSERT INTO projects VALUES ('b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', '河边小学', 'k-test', NULL, '{"format":1,"id":"k-test","name":"测试模块","kind":"流程","chapters":[{"id":"甲","title":"甲章"},{"id":"乙","title":"乙章"}],"steps":[{"id":"T1","title":"收集","segment":"甲","chapter":"甲","required":true,"tier":"常规","online":false,"after":[],"inputs":{"from_parent":true,"materials":[],"tables":[],"conclusions":[]},"concludes":[],"checklist":["有依据"],"output":{"tables":{"清单":["名称","数量"]}},"tools":["get_work_card","list_materials","search_materials","read_pages","view_page","save_progress","save_draft","ask_user","submit_package","report_deviation"],"method":[{"skill":"test-skill","file":"SKILL.md","headings":["收集"]}]},{"id":"T2","title":"判断","segment":"甲","chapter":"甲","required":true,"tier":"常规","online":false,"after":["T1"],"inputs":{"from_parent":false,"materials":[],"tables":["清单"],"conclusions":[]},"concludes":["甲.1"],"checklist":["有依据"],"output":{"tables":{}},"tools":["get_work_card","list_materials","search_materials","read_pages","view_page","save_progress","save_draft","ask_user","submit_package","report_deviation"],"method":[{"skill":"test-skill","file":"SKILL.md","headings":["判断"]}]},{"id":"T3","title":"任务","segment":"甲","chapter":"甲","required":true,"tier":"常规","online":false,"after":["T2"],"inputs":{"from_parent":false,"materials":[],"tables":[],"conclusions":[{"id":"甲.1","state":"已交回"}]},"concludes":["甲.2"],"checklist":["有依据"],"output":{"tables":{}},"tools":["get_work_card","list_materials","search_materials","read_pages","view_page","save_progress","save_draft","ask_user","submit_package","report_deviation"],"method":[{"skill":"test-skill","file":"SKILL.md","headings":["判断"]}]},{"id":"T4","title":"补充","segment":"乙","chapter":"乙","required":false,"tier":"常规","online":false,"after":["T3"],"inputs":{"from_parent":false,"materials":[],"tables":[],"conclusions":[{"id":"甲.2","state":"已确认"}]},"concludes":[],"checklist":["有依据"],"output":{"tables":{}},"tools":["get_work_card","list_materials","search_materials","read_pages","view_page","save_progress","save_draft","ask_user","submit_package","report_deviation"],"method":[{"skill":"test-skill","file":"SKILL.md","headings":["收尾"]}]},{"id":"T5","title":"收尾","segment":"乙","chapter":"乙","required":true,"tier":"常规","online":false,"after":["T3","T4"],"inputs":{"from_parent":false,"materials":[],"tables":[],"conclusions":[{"id":"甲.2","state":"已确认"}]},"concludes":["乙.1"],"checklist":["有依据"],"output":{"tables":{}},"tools":["get_work_card","list_materials","search_materials","read_pages","view_page","save_progress","save_draft","ask_user","submit_package","report_deviation"],"method":[{"skill":"test-skill","file":"SKILL.md","headings":["收尾"]}]}],"confirm_points":[{"id":"P1","title":"确认判断","conclusions":["甲.1"],"mainline":{"甲.1":["1"]}},{"id":"P2","title":"确认任务","conclusions":["甲.2"],"mainline":{"甲.2":["2"]}},{"id":"P3","title":"确认收尾","conclusions":["乙.1"],"mainline":{}}],"type_id":null}', NULL, 'ccc0872b-a555-426b-aa73-0fd53dbf307d', '2026-01-05T01:04:00.000Z');
INSERT INTO projects VALUES ('08e5b1a3-1ebf-4e8b-b306-803b364ed77c', '小学食堂', 'k-test', NULL, '{"format":1,"id":"k-test","name":"测试模块","kind":"流程","chapters":[{"id":"甲","title":"甲章"},{"id":"乙","title":"乙章"}],"steps":[{"id":"T1","title":"收集","segment":"甲","chapter":"甲","required":true,"tier":"常规","online":false,"after":[],"inputs":{"from_parent":true,"materials":[],"tables":[],"conclusions":[]},"concludes":[],"checklist":["有依据"],"output":{"tables":{"清单":["名称","数量"]}},"tools":["get_work_card","list_materials","search_materials","read_pages","view_page","save_progress","save_draft","ask_user","submit_package","report_deviation"],"method":[{"skill":"test-skill","file":"SKILL.md","headings":["收集"]}]},{"id":"T2","title":"判断","segment":"甲","chapter":"甲","required":true,"tier":"常规","online":false,"after":["T1"],"inputs":{"from_parent":false,"materials":[],"tables":["清单"],"conclusions":[]},"concludes":["甲.1"],"checklist":["有依据"],"output":{"tables":{}},"tools":["get_work_card","list_materials","search_materials","read_pages","view_page","save_progress","save_draft","ask_user","submit_package","report_deviation"],"method":[{"skill":"test-skill","file":"SKILL.md","headings":["判断"]}]},{"id":"T3","title":"任务","segment":"甲","chapter":"甲","required":true,"tier":"常规","online":false,"after":["T2"],"inputs":{"from_parent":false,"materials":[],"tables":[],"conclusions":[{"id":"甲.1","state":"已交回"}]},"concludes":["甲.2"],"checklist":["有依据"],"output":{"tables":{}},"tools":["get_work_card","list_materials","search_materials","read_pages","view_page","save_progress","save_draft","ask_user","submit_package","report_deviation"],"method":[{"skill":"test-skill","file":"SKILL.md","headings":["判断"]}]},{"id":"T4","title":"补充","segment":"乙","chapter":"乙","required":false,"tier":"常规","online":false,"after":["T3"],"inputs":{"from_parent":false,"materials":[],"tables":[],"conclusions":[{"id":"甲.2","state":"已确认"}]},"concludes":[],"checklist":["有依据"],"output":{"tables":{}},"tools":["get_work_card","list_materials","search_materials","read_pages","view_page","save_progress","save_draft","ask_user","submit_package","report_deviation"],"method":[{"skill":"test-skill","file":"SKILL.md","headings":["收尾"]}]},{"id":"T5","title":"收尾","segment":"乙","chapter":"乙","required":true,"tier":"常规","online":false,"after":["T3","T4"],"inputs":{"from_parent":false,"materials":[],"tables":[],"conclusions":[{"id":"甲.2","state":"已确认"}]},"concludes":["乙.1"],"checklist":["有依据"],"output":{"tables":{}},"tools":["get_work_card","list_materials","search_materials","read_pages","view_page","save_progress","save_draft","ask_user","submit_package","report_deviation"],"method":[{"skill":"test-skill","file":"SKILL.md","headings":["收尾"]}]}],"confirm_points":[{"id":"P1","title":"确认判断","conclusions":["甲.1"],"mainline":{"甲.1":["1"]}},{"id":"P2","title":"确认任务","conclusions":["甲.2"],"mainline":{"甲.2":["2"]}},{"id":"P3","title":"确认收尾","conclusions":["乙.1"],"mainline":{}}],"type_id":null}', 'b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', '2026-01-05T01:50:00.000Z');
INSERT INTO project_inputs VALUES ('08e5b1a3-1ebf-4e8b-b306-803b364ed77c', '甲.1', 'b2ab05f1-993f-4140-b2cd-b6a1af6a23b8');
INSERT INTO members VALUES ('b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', '负责人');
INSERT INTO members VALUES ('b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '成员');
INSERT INTO members VALUES ('b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', 'd7d1d517-e127-4293-a0c4-c85198fe5196', '只读');
INSERT INTO members VALUES ('08e5b1a3-1ebf-4e8b-b306-803b364ed77c', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', '负责人');
INSERT INTO files VALUES ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 1200);
INSERT INTO files VALUES ('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 1300);
INSERT INTO files VALUES ('cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc', 800);
INSERT INTO materials VALUES ('30ccd06d-b6a9-4f7e-a353-abf24dcb7edd', 'b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', 0, 2);
INSERT INTO materials VALUES ('defa92da-be0e-43fa-81eb-49d0d5cf0432', 'b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', 1, 1);
INSERT INTO material_versions VALUES ('30ccd06d-b6a9-4f7e-a353-abf24dcb7edd', 1, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '规划条件.pdf', '项目资料/规划条件.pdf', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '2026-01-05T01:07:00.000Z');
INSERT INTO material_versions VALUES ('30ccd06d-b6a9-4f7e-a353-abf24dcb7edd', 2, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', '规划条件.pdf', '项目资料/规划条件.pdf', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '2026-01-05T01:08:00.000Z');
INSERT INTO material_versions VALUES ('defa92da-be0e-43fa-81eb-49d0d5cf0432', 1, 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc', '内部报价.xlsx', '项目资料/内部报价.xlsx', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '2026-01-05T01:09:00.000Z');
INSERT INTO tasks VALUES ('e25bb471-4d15-4304-963d-bcb48052a4ab', 'b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', 'T1', 'submitted', 2, NULL);
INSERT INTO tasks VALUES ('c9107c42-23d2-4d04-96ad-cf10980a7fea', 'b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', 'T2', 'submitted', 1, NULL);
INSERT INTO tasks VALUES ('999dea02-0c37-412d-a514-278ad4d0b45a', 'b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', 'T3', 'returned', NULL, '缺面积');
INSERT INTO tasks VALUES ('2dd601c6-e8b3-4adb-9d99-327baa91cc82', 'b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', 'T4', 'todo', NULL, NULL);
INSERT INTO tasks VALUES ('1d193e3a-0778-4676-bac2-847263872fe4', 'b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', 'T5', 'todo', NULL, NULL);
INSERT INTO tasks VALUES ('3b0ddf8d-0882-4c14-b540-1a21ccf42e66', '08e5b1a3-1ebf-4e8b-b306-803b364ed77c', 'T1', 'running', NULL, NULL);
INSERT INTO tasks VALUES ('7219f20a-d7a2-43c4-a94c-e92a88843cf1', '08e5b1a3-1ebf-4e8b-b306-803b364ed77c', 'T2', 'todo', NULL, NULL);
INSERT INTO tasks VALUES ('bf9193a9-b450-4661-8244-86afbd79c36c', '08e5b1a3-1ebf-4e8b-b306-803b364ed77c', 'T3', 'todo', NULL, NULL);
INSERT INTO tasks VALUES ('b7bcead0-19b3-4050-9290-f74333c4e974', '08e5b1a3-1ebf-4e8b-b306-803b364ed77c', 'T4', 'todo', NULL, NULL);
INSERT INTO tasks VALUES ('4a9050d8-8dfa-4a99-9134-5b5dc6c0f9c9', '08e5b1a3-1ebf-4e8b-b306-803b364ed77c', 'T5', 'todo', NULL, NULL);
INSERT INTO authorizations VALUES ('a3ed1f9e-3e85-44d6-ae19-aab6b7e1e8bc', 'b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', '["T1"]', '["30ccd06d-b6a9-4f7e-a353-abf24dcb7edd","defa92da-be0e-43fa-81eb-49d0d5cf0432"]', '[]', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', '2026-01-05T01:11:00.000Z');
INSERT INTO authorizations VALUES ('68d2fa86-259d-4124-97b8-446a0d8e63f2', 'b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', '["T4"]', '[]', '["T3","甲.2"]', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', '2026-01-05T01:46:00.000Z');
INSERT INTO authorizations VALUES ('2e4bcb03-b89e-4013-b27f-42099cd4c0b9', '08e5b1a3-1ebf-4e8b-b306-803b364ed77c', '["T1"]', '[]', '[]', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', '2026-01-05T01:51:00.000Z');
INSERT INTO runs VALUES ('a39e0d5c-366f-4e0b-b093-5cafc6e3f0a5', 'b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', 'e25bb471-4d15-4304-963d-bcb48052a4ab', NULL, 'work', 'a3ed1f9e-3e85-44d6-ae19-aab6b7e1e8bc', '[{"kind":"material","id":"30ccd06d-b6a9-4f7e-a353-abf24dcb7edd","project_id":"b2ab05f1-993f-4140-b2cd-b6a1af6a23b8","version":2,"digest":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"},{"kind":"answer","id":"4bec2c72-a61c-4f3e-8d4a-b50e5a174a4d","project_id":"b2ab05f1-993f-4140-b2cd-b6a1af6a23b8","version":2,"digest":"3b4621b60fdb9a6b7fe8bb465fc39c0b3b47245313b7c644f8579e27fa8e8c03"}]', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '2026-01-05T01:12:00.000Z', '2026-01-05T01:29:00.000Z', '已交回', 1);
INSERT INTO runs VALUES ('7af31fd6-5c7a-428f-a51f-c2fe52ec4875', 'b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', 'c9107c42-23d2-4d04-96ad-cf10980a7fea', 'P1', 'review', NULL, '{"fingerprint":"7fa021952d8639a95890b5be604876170722813b3918dbb50a84629578ce7d22"}', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '2026-01-05T01:34:00.000Z', '2026-01-05T01:39:00.000Z', '复核完了', 1);
INSERT INTO runs VALUES ('ad1aa68e-5bd3-45a8-be68-c3248259196b', 'b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', '2dd601c6-e8b3-4adb-9d99-327baa91cc82', NULL, 'work', '68d2fa86-259d-4124-97b8-446a0d8e63f2', '[{"kind":"answer","id":"4bec2c72-a61c-4f3e-8d4a-b50e5a174a4d","project_id":"b2ab05f1-993f-4140-b2cd-b6a1af6a23b8","version":2,"digest":"3b4621b60fdb9a6b7fe8bb465fc39c0b3b47245313b7c644f8579e27fa8e8c03"}]', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '2026-01-05T01:47:00.000Z', '2026-01-05T01:48:00.000Z', '先停一下', 0);
INSERT INTO runs VALUES ('2ff8bfc9-2662-4303-ab9f-50518aec925d', '08e5b1a3-1ebf-4e8b-b306-803b364ed77c', '3b0ddf8d-0882-4c14-b540-1a21ccf42e66', NULL, 'work', '2e4bcb03-b89e-4013-b27f-42099cd4c0b9', '[{"kind":"parent","id":"甲.1","project_id":"b2ab05f1-993f-4140-b2cd-b6a1af6a23b8","version":1,"digest":"b82d70d99abb448b43d421414eebc31e1710d076d66a508021df82ed1c569f57"}]', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', '2026-01-05T01:52:00.000Z', NULL, NULL, 0);
INSERT INTO claims VALUES ('3b0ddf8d-0882-4c14-b540-1a21ccf42e66', '2ff8bfc9-2662-4303-ab9f-50518aec925d', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', '2026-01-05T02:07:00.000Z');
INSERT INTO result_versions VALUES ('e25bb471-4d15-4304-963d-bcb48052a4ab', 1, 'a39e0d5c-366f-4e0b-b093-5cafc6e3f0a5', 'gpt', '{"title":"成果","narrative":"正文","facts":[{"text":"一条事实","source":{"material_id":"30ccd06d-b6a9-4f7e-a353-abf24dcb7edd","page":1,"grade":"A"},"mark":"●"},{"text":"一条事实","source":{"question_id":"4bec2c72-a61c-4f3e-8d4a-b50e5a174a4d"},"mark":"●"}],"assumptions":[],"questions":[],"actions":[],"data":{"tables":{"清单":{"columns":["名称","数量"],"rows":[{"cells":{"名称":"桌子","数量":2}}]}}}}', '[{"kind":"material","id":"30ccd06d-b6a9-4f7e-a353-abf24dcb7edd","project_id":"b2ab05f1-993f-4140-b2cd-b6a1af6a23b8","version":2,"digest":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"},{"kind":"answer","id":"4bec2c72-a61c-4f3e-8d4a-b50e5a174a4d","project_id":"b2ab05f1-993f-4140-b2cd-b6a1af6a23b8","version":2,"digest":"3b4621b60fdb9a6b7fe8bb465fc39c0b3b47245313b7c644f8579e27fa8e8c03"}]', '[]', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '2026-01-05T01:27:00.000Z');
INSERT INTO result_versions VALUES ('c9107c42-23d2-4d04-96ad-cf10980a7fea', 1, NULL, 'user', '{"title":"成果","narrative":"正文","facts":[],"assumptions":[],"questions":[],"actions":[],"conclusions":{"甲.1":{"summary":"第一稿","mainline":{"1":"判断：第一稿"}}}}', '[{"kind":"result","id":"e25bb471-4d15-4304-963d-bcb48052a4ab","project_id":"b2ab05f1-993f-4140-b2cd-b6a1af6a23b8","version":1,"digest":"0ff8501b990431fb54e88122465ecb211af1e059cbf8e4504fec7ba636148eee"}]', '[]', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '2026-01-05T01:30:00.000Z');
INSERT INTO result_versions VALUES ('e25bb471-4d15-4304-963d-bcb48052a4ab', 2, NULL, 'user', '{"title":"成果","narrative":"补了一句","facts":[],"assumptions":[],"questions":[],"actions":[],"data":{"tables":{"清单":{"columns":["名称","数量"],"rows":[{"cells":{"名称":"桌子","数量":2}}]}}}}', '[]', '[]', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', '2026-01-05T01:31:00.000Z');
INSERT INTO result_versions VALUES ('999dea02-0c37-412d-a514-278ad4d0b45a', 1, NULL, 'external', '{"title":"成果","narrative":"正文","facts":[],"assumptions":[],"questions":[],"actions":[],"conclusions":{"甲.2":{"summary":"第一稿","mainline":{"2":"任务：第一稿"}}}}', '[{"kind":"conclusion","id":"甲.1","project_id":"b2ab05f1-993f-4140-b2cd-b6a1af6a23b8","version":1,"digest":"b82d70d99abb448b43d421414eebc31e1710d076d66a508021df82ed1c569f57"}]', '[]', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '2026-01-05T01:43:00.000Z');
INSERT INTO basis_acks VALUES ('c9107c42-23d2-4d04-96ad-cf10980a7fea', 1, 'result:e25bb471-4d15-4304-963d-bcb48052a4ab', '68534a01f5eeda1c4d8560afe55390caa30d5624628365cbf8c5dd8a4c0c5171', '只补了一句话', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '2026-01-05T01:33:00.000Z');
INSERT INTO step_drops VALUES ('738587cb-38bb-4395-b64f-57111ce0f19a', '2dd601c6-e8b3-4adb-9d99-327baa91cc82', 0, '甲方说不用做', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', '2026-01-05T01:49:00.000Z');
INSERT INTO run_notes VALUES ('391844e5-e7c6-4837-8da6-ef53d84c0a5c', 'a39e0d5c-366f-4e0b-b093-5cafc6e3f0a5', 'e25bb471-4d15-4304-963d-bcb48052a4ab', 'progress', '{"done":["看完规划条件"],"next":"列清单","blockers":[]}', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '2026-01-05T01:17:00.000Z');
INSERT INTO run_notes VALUES ('8f7912bd-b2f4-46ec-acae-c0df39cda785', 'a39e0d5c-366f-4e0b-b093-5cafc6e3f0a5', 'e25bb471-4d15-4304-963d-bcb48052a4ab', 'deviation', '{"what":"没有数量","why":"资料里没写"}', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '2026-01-05T01:19:00.000Z');
INSERT INTO run_notes VALUES ('4d158f9c-7e53-4874-84c1-d1f55d3585f0', 'a39e0d5c-366f-4e0b-b093-5cafc6e3f0a5', 'e25bb471-4d15-4304-963d-bcb48052a4ab', 'submission', '{"version":1,"answers":[{"item":"有依据","ok":true,"note":"规划条件第 1 页"}]}', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '2026-01-05T01:29:00.000Z');
INSERT INTO run_notes VALUES ('f605b0c2-be51-468a-b0f1-39a3ce30b7a6', '7af31fd6-5c7a-428f-a51f-c2fe52ec4875', NULL, 'review', '{"fingerprint":"7fa021952d8639a95890b5be604876170722813b3918dbb50a84629578ce7d22","items":[{"severity":"提醒","text":"面积再核一遍","step_id":"T2"}]}', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '2026-01-05T01:39:00.000Z');
INSERT INTO questions VALUES ('4bec2c72-a61c-4f3e-8d4a-b50e5a174a4d', 'b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', 'e25bb471-4d15-4304-963d-bcb48052a4ab', 'a39e0d5c-366f-4e0b-b093-5cafc6e3f0a5', '{"question":"做几层？","options":["两层","三层"],"affects":"清单"}', '2026-01-05T01:21:00.000Z', NULL);
INSERT INTO answer_versions VALUES ('4bec2c72-a61c-4f3e-8d4a-b50e5a174a4d', 1, '{"answer":"两层"}', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '2026-01-05T01:22:00.000Z');
INSERT INTO answer_versions VALUES ('4bec2c72-a61c-4f3e-8d4a-b50e5a174a4d', 2, '{"answer":"三层"}', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', '2026-01-05T01:23:00.000Z');
INSERT INTO confirmations VALUES ('4aaa3239-5e98-4103-8756-f3b5b7d5981f', 'b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', 'P1', '7fa021952d8639a95890b5be604876170722813b3918dbb50a84629578ce7d22', '[{"conclusion":"甲.1","step_id":"T2","task_id":"c9107c42-23d2-4d04-96ad-cf10980a7fea","version":1}]', 'confirmed', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '2026-01-05T01:40:00.000Z', 'f605b0c2-be51-468a-b0f1-39a3ce30b7a6', '[]', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', '赵甲', '2026-01-05T01:42:00.000Z', NULL, NULL, NULL, NULL);
INSERT INTO confirmations VALUES ('9adba717-0725-4378-9774-f4e151cc17a3', 'b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', 'P2', '17ad99a450b4cf52681c6f9cd010c775758051ebe82dd6cd96b8cd8522527534', '[{"conclusion":"甲.2","step_id":"T3","task_id":"999dea02-0c37-412d-a514-278ad4d0b45a","version":1}]', 'returned', '3029232c-c539-4ab0-ade3-d3ac50015d4e', '2026-01-05T01:44:00.000Z', NULL, '[]', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', '赵甲', '2026-01-05T01:45:00.000Z', '缺面积', NULL, NULL, NULL);
INSERT INTO mainline_versions VALUES ('b2ab05f1-993f-4140-b2cd-b6a1af6a23b8', 1, '{"1":{"text":"判断：第一稿","conclusion":"甲.1","confirmation_id":"4aaa3239-5e98-4103-8756-f3b5b7d5981f"}}', '4aaa3239-5e98-4103-8756-f3b5b7d5981f', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', '2026-01-05T01:42:00.000Z');
INSERT INTO requests VALUES ('8c047096-de25-496b-b5f3-9750c1adb9d2', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', 'createProject', '5d2670beb1ec512ca8c3817fc2d2480daa536b5b1df7dd34df902f8c09308dd9', '{"project_id":"b2ab05f1-993f-4140-b2cd-b6a1af6a23b8"}', '2026-01-05T01:04:00.000Z');
INSERT INTO requests VALUES ('a4b45453-ba58-43dd-b99b-a3780ed48672', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', 'setMember', '75200d4deae2a1628527f410f26406909646e4de9c83599e35bd5e0623318f42', 'null', '2026-01-05T01:05:00.000Z');
INSERT INTO requests VALUES ('745f30d8-e127-4215-a85e-f33a28489fae', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', 'setMember', '3de2ecf629c0a24e3a920006ce7dfe4dccb9316ad7aa5ab93732115f9450fa11', 'null', '2026-01-05T01:06:00.000Z');
INSERT INTO requests VALUES ('227a4503-9a39-4a5e-9acb-ba73ef7e7ae5', '3029232c-c539-4ab0-ade3-d3ac50015d4e', 'registerMaterial', '893cd7d0b7e670a4b313d5ff0655a9d776f7589450bc495887f90b542004e708', '{"material_id":"30ccd06d-b6a9-4f7e-a353-abf24dcb7edd","version":1,"duplicate":false}', '2026-01-05T01:07:00.000Z');
INSERT INTO requests VALUES ('18c02849-7f29-484e-8f9f-a8ceccad49af', '3029232c-c539-4ab0-ade3-d3ac50015d4e', 'registerMaterial', '6b652efc9729eee518d9d2bf1735225e5c98b150651ccbb2b32026f4fdd3fc84', '{"material_id":"30ccd06d-b6a9-4f7e-a353-abf24dcb7edd","version":2,"duplicate":false}', '2026-01-05T01:08:00.000Z');
INSERT INTO requests VALUES ('ab5c9b89-61a0-4a0d-8c9d-c93d238abffe', '3029232c-c539-4ab0-ade3-d3ac50015d4e', 'registerMaterial', '69c79daa2a2fb1a8e18734acd8cfe8d9ac93440958803d2a8b8b71ff0634ac6d', '{"material_id":"defa92da-be0e-43fa-81eb-49d0d5cf0432","version":1,"duplicate":false}', '2026-01-05T01:09:00.000Z');
INSERT INTO requests VALUES ('4340465b-fecc-4881-b02f-c049a0ee5e07', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', 'setMaterialHidden', 'a0419a7ed69fde6005af4da78c1686fa3c05060643cd0fae16fa579c6f31e273', 'null', '2026-01-05T01:10:00.000Z');
INSERT INTO requests VALUES ('bd43b02e-e5f6-4561-a677-64ec29ef4850', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', 'authorizeWork', 'b085877e698a19c1c73f08bb7562a8280a06aff23aab1956868e677ede5ad097', '{"authorization_id":"a3ed1f9e-3e85-44d6-ae19-aab6b7e1e8bc"}', '2026-01-05T01:11:00.000Z');
INSERT INTO requests VALUES ('7356ebe1-24df-4cd3-b197-4547e61d741d', '3029232c-c539-4ab0-ade3-d3ac50015d4e', 'startRun', '52093af54cb72639dffa0c1b020976acbf383af468371111b20ad057b5848fad', '{"run_id":"a39e0d5c-366f-4e0b-b093-5cafc6e3f0a5","task_id":"e25bb471-4d15-4304-963d-bcb48052a4ab","expires_at":"2026-01-05T01:27:00.000Z"}', '2026-01-05T01:12:00.000Z');
INSERT INTO requests VALUES ('087bed7c-35a0-4845-bf53-6770ff8a698e', 'a39e0d5c-366f-4e0b-b093-5cafc6e3f0a5', 'gpt.save_progress', '9235eba18e0fbc39befd11846f45829da8c64d5e96d9f303e55517430c51ae5b', 'null', '2026-01-05T01:17:00.000Z');
INSERT INTO requests VALUES ('ecf1fc81-dd92-4017-a70b-a5835ec31322', 'a39e0d5c-366f-4e0b-b093-5cafc6e3f0a5', 'gpt.report_deviation', '54b6bd43bb843c8cdae137c17f0e11d6fad9c23924c8abe0befd8c242b2c56eb', 'null', '2026-01-05T01:19:00.000Z');
INSERT INTO requests VALUES ('ad33176f-da1b-4c37-a91d-ccf0e0d543f9', 'a39e0d5c-366f-4e0b-b093-5cafc6e3f0a5', 'gpt.ask_user', 'd6520583eec6e0e90f657ee9cdf1f06b0df09c4cee42f6b8cd5ccb752f762701', '{"question_id":"4bec2c72-a61c-4f3e-8d4a-b50e5a174a4d"}', '2026-01-05T01:21:00.000Z');
INSERT INTO requests VALUES ('e08e7be4-d50d-4240-9d2b-93747fb76e29', '3029232c-c539-4ab0-ade3-d3ac50015d4e', 'answerQuestion', '0b656b2bd6a637271fa33180aedf3892e4156b89695c07a97982c73cd35aa295', '{"version":1}', '2026-01-05T01:22:00.000Z');
INSERT INTO requests VALUES ('cf9caf64-ab24-4901-aa95-639dea35477d', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', 'answerQuestion', '8e378cbaf9f1713cad850572b85ae36d16ac03f8543fd7b4e261b721e5cdbe5b', '{"version":2}', '2026-01-05T01:23:00.000Z');
INSERT INTO requests VALUES ('5a6c9270-e84b-4111-a0ee-06c150fc93e1', 'a39e0d5c-366f-4e0b-b093-5cafc6e3f0a5', 'gpt.save_draft', '6130217bfe73b4f7fed53f6de10e76f53c7072583a9799b3a56a551baa484146', '{"version":1}', '2026-01-05T01:27:00.000Z');
INSERT INTO requests VALUES ('40545df5-f0dd-4a1c-995c-f15b1d95b0b8', 'a39e0d5c-366f-4e0b-b093-5cafc6e3f0a5', 'gpt.submit_package', '0181cbd5fdda7b984b468ccf271908a24132a9b0065b4749151acfe25d63ad12', '{"version":1}', '2026-01-05T01:29:00.000Z');
INSERT INTO requests VALUES ('df3adbd6-fb3e-40b0-9d03-df6b19c0eb71', '3029232c-c539-4ab0-ade3-d3ac50015d4e', 'saveUserResult', 'bab1914c26105a5c5a7bb9f713a80eca69124917669cbca44142ab67a90fad9c', '{"version":1}', '2026-01-05T01:30:00.000Z');
INSERT INTO requests VALUES ('8301ef47-278f-4e5c-b8f7-7f96391eeebb', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', 'saveUserResult', '7b99c275a63412c21a78d98842f1075a35e419c68360c7d3577b5a50444d4116', '{"version":2}', '2026-01-05T01:31:00.000Z');
INSERT INTO requests VALUES ('25db39af-49fd-478d-a53f-a37c1ac3a2db', '3029232c-c539-4ab0-ade3-d3ac50015d4e', 'acknowledgeChanges', 'eea8be32c25f5d69a94d04335c866d6ea3bd71ecd0b0732436451c11eb3fea9b', 'null', '2026-01-05T01:33:00.000Z');
INSERT INTO requests VALUES ('526499f7-37e1-4f25-a805-7d537da8a20e', '3029232c-c539-4ab0-ade3-d3ac50015d4e', 'startReview', '3b02dcdce49efb88c35194d9fb90d9416e88e25975c14b5e0723de40a7017f07', '{"run_id":"7af31fd6-5c7a-428f-a51f-c2fe52ec4875","expires_at":"2026-01-05T01:49:00.000Z"}', '2026-01-05T01:34:00.000Z');
INSERT INTO requests VALUES ('0a974a67-f0e3-49b2-b292-36b943602e17', '7af31fd6-5c7a-428f-a51f-c2fe52ec4875', 'gpt.save_review', '750d7a9e1b587179c721a764a28b11a4419e856e53432f98dd223ad464488d2a', 'null', '2026-01-05T01:39:00.000Z');
INSERT INTO requests VALUES ('71d9640a-d264-46bb-95c5-09755d0115ae', '3029232c-c539-4ab0-ade3-d3ac50015d4e', 'requestConfirmation', '7e5f8c38ca82219c5aea33819db3f109f7c9509ce8f7188506ffb7f566177e59', '{"confirmation_id":"4aaa3239-5e98-4103-8756-f3b5b7d5981f"}', '2026-01-05T01:40:00.000Z');
INSERT INTO requests VALUES ('8179c33c-c260-4688-bc62-437e19ccf4ba', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', 'confirm', '24f7664d8ecc2469d868ee67d4a193b6d192afd5e003b5e03cd633b31f631589', '{"mainline_version":1}', '2026-01-05T01:42:00.000Z');
INSERT INTO requests VALUES ('61bd95db-6a56-4a76-ac01-1753032ac4d2', '3029232c-c539-4ab0-ade3-d3ac50015d4e', 'saveUserResult', '3f92e511b987735b7b5720b4d1128bae2a9997d3dbcfc9d511fe4a251eaeac0a', '{"version":1}', '2026-01-05T01:43:00.000Z');
INSERT INTO requests VALUES ('54ee2434-4c6d-4f9c-8947-c0d502f0f7b5', '3029232c-c539-4ab0-ade3-d3ac50015d4e', 'requestConfirmation', 'e718b256c7ed8964467c046ec65582d736ceeab40ed99924125d83c9f3f4e04c', '{"confirmation_id":"9adba717-0725-4378-9774-f4e151cc17a3"}', '2026-01-05T01:44:00.000Z');
INSERT INTO requests VALUES ('4c8fff77-c69c-4917-9153-b10d3c676d4d', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', 'returnConfirmation', 'b0ec015b2718d558f9bb493dc648ac7f15fbbc249dc1cefcb9a9df06f8b8a071', 'null', '2026-01-05T01:45:00.000Z');
INSERT INTO requests VALUES ('639b2fbc-4acb-4b48-b8bf-1dbff60dc1b0', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', 'authorizeWork', '1d90a15c6f02a500c8edd6c57039b0e8ded6bf902b6ce43a076f0af9f2377f9d', '{"authorization_id":"68d2fa86-259d-4124-97b8-446a0d8e63f2"}', '2026-01-05T01:46:00.000Z');
INSERT INTO requests VALUES ('c06057bc-4757-4298-a07f-ccbe620314a8', '3029232c-c539-4ab0-ade3-d3ac50015d4e', 'startRun', '7b586d8dfc73484e7325aba21f591afea4cc9fb8bf9f6d37d4bfd6cd2f98fafe', '{"run_id":"ad1aa68e-5bd3-45a8-be68-c3248259196b","task_id":"2dd601c6-e8b3-4adb-9d99-327baa91cc82","expires_at":"2026-01-05T02:02:00.000Z"}', '2026-01-05T01:47:00.000Z');
INSERT INTO requests VALUES ('f8bc727a-b995-4d06-976d-08979a148f30', '3029232c-c539-4ab0-ade3-d3ac50015d4e', 'stopRun', 'f8f077b9e25ce068422239d78fc60346804a2d38a97765cc1679fe29824e5126', 'null', '2026-01-05T01:48:00.000Z');
INSERT INTO requests VALUES ('91ef9066-8f83-434a-a619-d7f3e841609d', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', 'dropStep', 'de13c8cad79dd9490a45f5f5fdd889ba115831020498e911bb97927d9f8b1d59', 'null', '2026-01-05T01:49:00.000Z');
INSERT INTO requests VALUES ('ff07ff12-e8db-4bdb-9c98-c0413c531a3b', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', 'createProject', '2775dcedd1406392acf82063fa5fc4e47a972cd8f56c0fb9de8b8d1b185a563e', '{"project_id":"08e5b1a3-1ebf-4e8b-b306-803b364ed77c"}', '2026-01-05T01:50:00.000Z');
INSERT INTO requests VALUES ('d4639435-a669-4968-acd3-59f41295c476', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', 'authorizeWork', '718254ac018b09ddad12612c22c734c3f1e36167e378fa26df76d668bb670020', '{"authorization_id":"2e4bcb03-b89e-4013-b27f-42099cd4c0b9"}', '2026-01-05T01:51:00.000Z');
INSERT INTO requests VALUES ('741a80cc-270c-4d34-84eb-22ce86bada0d', 'ccc0872b-a555-426b-aa73-0fd53dbf307d', 'startRun', '0ca3267acb4ab7b8b97ef0bd611fc5c4f13a4d8309c285da4e57d8d9526bd093', '{"run_id":"2ff8bfc9-2662-4303-ab9f-50518aec925d","task_id":"3b0ddf8d-0882-4c14-b540-1a21ccf42e66","expires_at":"2026-01-05T02:07:00.000Z"}', '2026-01-05T01:52:00.000Z');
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
