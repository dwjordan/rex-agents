-- Run by the plugin as `rex do watch.lua --all`. Prints one JSON line per
-- snapshot of every terminal in every session that has a program status
-- (OSC 7501), such as Claude Code. Events only trigger a fresh snapshot; the
-- snapshot itself is always read from the server, so a missed event costs at
-- most one resync interval.

local T = "com.superlogical.terminal"
local DEBOUNCE_S = 0.1
local RESYNC_S = 15

local attached = {}
local pending = false

local function emit(value)
  io.write(rex.json.encode(value), "\n")
  io.flush()
end

-- Calls into a session only work once this script is attached to it.
local function view_of(session_id)
  if not attached[session_id] then
    local ok, err = rex.session.attach{ session_id = session_id }
    if not ok then return nil, err end
    attached[session_id] = true
  end
  local view, err = rex.session.view{ session_id = session_id }
  if not view then
    -- The attachment may have lapsed; try once more from scratch.
    attached[session_id] = nil
    local ok = rex.session.attach{ session_id = session_id }
    if not ok then return nil, err end
    attached[session_id] = true
    view, err = rex.session.view{ session_id = session_id }
  end
  return view, err
end

local function pwd_of(session_id, block_id)
  local res = rex.block.call(T, "pwd", { session_id = session_id, block_id = block_id })
  return res and res.pwd or nil
end

local function agents_in(session, out)
  local view, err = view_of(session.session_id)
  if not view then
    rex.log("warn", "rex-agents: view " .. session.session_id .. ": " .. tostring(err))
    return
  end
  for _, window in ipairs(view.windows or {}) do
    local active = window.window_id == view.active_window_id
    for _, layer in ipairs(window.layers or {}) do
      for _, block in ipairs(layer.blocks or {}) do
        if block.creator_name == T then
          local status = rex.block.call(T, "program_status", {
            session_id = session.session_id,
            block_id = block.block_id,
          })
          local records = status and status.records
          if type(records) == "table" and #records > 0 then
            table.insert(out, {
              session_id = session.session_id,
              session_label = session.label,
              window_id = window.window_id,
              window_label = window.label,
              block_id = block.block_id,
              block_label = block.label,
              -- The pane the session shows when it's on screen.
              focused = active and window.focused_block_id == block.block_id,
              pwd = pwd_of(session.session_id, block.block_id),
              records = records,
            })
          end
        end
      end
    end
  end
end

local function snapshot()
  local list, err = rex.call("session.list")
  if not list then
    emit({ type = "error", error = tostring(err) })
    return
  end
  local live, agents = {}, {}
  for _, session in ipairs(list.sessions or {}) do
    live[session.session_id] = true
    agents_in(session, agents)
  end
  for id in pairs(attached) do
    if not live[id] then attached[id] = nil end
  end
  emit({ type = "snapshot", agents = agents })
end

local function schedule()
  if pending then return end
  pending = true
  rex.after(DEBOUNCE_S, function()
    pending = false
    snapshot()
  end)
end

for _, name in ipairs({
  "terminal.program_status_changed",
  "terminal.program_status_removed",
  "terminal.pwd_changed",
  "block_closed",
  "window_closed",
  "active_window_changed",
  "session_view_changed",
  "session_label_changed",
  "session_created",
  "session_destroyed",
}) do
  rex.on(name, function() schedule() end)
end

rex.every(RESYNC_S, snapshot)
rex.after(0, snapshot)
