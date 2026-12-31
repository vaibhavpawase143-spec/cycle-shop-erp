const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { withShopRls } = require('../middleware/authRls');
const { saveAvatarFile } = require('../utils/avatarUpload');
const { UUID_REGEX } = require('../utils/schemaHelpers');

const MOBILE_REGEX = /^[6-9]\d{9}$/;

async function enqueueSync(client, shopId, entityType, entityId, operation, payload) {
  await client.query(
    `INSERT INTO sync_queue (id, shop_id, entity_type, entity_id, operation, payload, status)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'PENDING')`,
    [crypto.randomUUID(), shopId, entityType, entityId, operation, JSON.stringify(payload)]
  );
}

async function resolveActiveFirmId(client, shopId, tokenFirmId) {
  if (tokenFirmId) return tokenFirmId;
  const res = await client.query(
    `SELECT firm_id FROM shop_firm_map WHERE shop_id = $1 ORDER BY is_default DESC LIMIT 1`,
    [shopId]
  );
  return res.rows[0]?.firm_id || null;
}

// ----------------------------------------------------------------------------
// 1. Staff Directory & Multi-Shop Access
// ----------------------------------------------------------------------------

async function listStaff(req, res) {
  const { shop_id: shopId, owner_id: ownerId } = req.user;
  try {
    const data = await withShopRls(shopId, async (client) => {
      const staffRes = await client.query(
        `SELECT u.id, u.shop_id, u.owner_id, u.role_id, r.name AS role_name,
                u.full_name, u.username, u.phone, u.email,
                u.designation, u.joining_date, u.base_salary, u.emergency_contact, u.address,
                u.profile_photo_url,
                COALESCE(u.discount_limit_type, 'PERCENT') AS discount_limit_type,
                COALESCE(u.discount_limit_value, 10)::numeric AS discount_limit_value,
                u.is_active, u.created_at
         FROM users u
         JOIN roles r ON r.id = u.role_id
         WHERE u.shop_id = $1
            OR EXISTS (
              SELECT 1 FROM user_shop_access usa
              WHERE usa.user_id = u.id AND usa.shop_id = $1
            )
         ORDER BY (r.name = 'OWNER') DESC, u.created_at ASC`,
        [shopId]
      );

      const userIds = staffRes.rows.map((u) => u.id);
      let accessMap = {};
      if (userIds.length > 0) {
        const accessRes = await client.query(
          `SELECT usa.user_id, s.id AS shop_id, s.name AS shop_name, s.code AS shop_code
           FROM user_shop_access usa
           JOIN shops s ON s.id = usa.shop_id
           WHERE usa.user_id = ANY($1::uuid[])`,
          [userIds]
        );
        for (const row of accessRes.rows) {
          if (!accessMap[row.user_id]) accessMap[row.user_id] = [];
          accessMap[row.user_id].push({
            shop_id: row.shop_id,
            shop_name: row.shop_name,
            shop_code: row.shop_code,
          });
        }
      }

      const ownerShopsRes = await client.query(
        `SELECT id, name, code AS shop_code
         FROM shops
         WHERE id = $1 OR owner_id = $2
         ORDER BY created_at ASC`,
        [shopId, ownerId || null]
      );

      return {
        staff: staffRes.rows.map((u) => ({
          ...u,
          shop_access: accessMap[u.id] || [],
        })),
        owner_shops: ownerShopsRes.rows,
      };
    });

    return res.json(data);
  } catch (err) {
    console.error('listStaff error:', err);
    return res.status(500).json({ error: 'Failed to load staff directory' });
  }
}

async function createStaff(req, res) {
  const { shop_id: shopId, owner_id: ownerId } = req.user;
  const {
    full_name,
    phone,
    email = '',
    password,
    role_id,
    designation = '',
    joining_date,
    base_salary = 0,
    emergency_contact = '',
    address = '',
    shop_ids = [],
  } = req.body || {};

  const cleanName = String(full_name || '').trim();
  const cleanPhone = String(phone || '').trim();
  const tempPassword = String(password || '123456');

  if (!cleanName || !MOBILE_REGEX.test(cleanPhone) || !role_id) {
    return res.status(400).json({
      error: 'Full name, valid 10-digit mobile number, and role are required',
    });
  }
  if (tempPassword.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  const targetShopIds = Array.isArray(shop_ids) && shop_ids.length > 0
    ? [...new Set([shopId, ...shop_ids])]
    : [shopId];

  const userId = crypto.randomUUID();

  try {
    const created = await withShopRls(shopId, async (client) => {
      // Enforce max_users license seat limit
      const licRes = await client.query(
        `SELECT max_users FROM licenses WHERE shop_id = $1 LIMIT 1`,
        [shopId]
      );
      const maxUsers = licRes.rows[0]?.max_users || 10;
      const userCountRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM users WHERE shop_id = $1 AND is_active = TRUE`,
        [shopId]
      );
      if ((userCountRes.rows[0]?.cnt || 0) >= maxUsers) {
        const err = new Error(`User seat limit reached (${maxUsers} max users on current plan). Upgrade license to add more staff.`);
        err.statusCode = 403;
        throw err;
      }

      const existing = await client.query(
        `SELECT id FROM users WHERE phone = $1 OR username = $1 LIMIT 1`,
        [cleanPhone]
      );
      if (existing.rows.length > 0) {
        const err = new Error('A staff member or user with this mobile number already exists');
        err.statusCode = 409;
        throw err;
      }

      const passwordHash = await bcrypt.hash(tempPassword, 10);

      const userRes = await client.query(
        `INSERT INTO users (
           id, shop_id, owner_id, role_id, full_name, username, email, phone,
           password_hash, designation, joining_date, base_salary, emergency_contact, address
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, COALESCE($11::date, CURRENT_DATE), $12, $13, $14)
         RETURNING id, shop_id, owner_id, role_id, full_name, username, email, phone,
                   designation, joining_date, base_salary, emergency_contact, address, is_active, created_at`,
        [
          userId,
          shopId,
          ownerId || null,
          role_id,
          cleanName,
          cleanPhone,
          String(email || '').trim() || null,
          cleanPhone,
          passwordHash,
          String(designation || '').trim() || null,
          joining_date || null,
          Number(base_salary) || 0,
          String(emergency_contact || '').trim() || null,
          String(address || '').trim() || null,
        ]
      );
      const user = userRes.rows[0];

      // Assign multi-shop access (temporarily set RLS context per shop if needed)
      for (const targetId of targetShopIds) {
        await client.query("SELECT set_config('app.current_shop_id', $1, true)", [targetId]);
        await client.query(
          `INSERT INTO user_shop_access (id, user_id, shop_id, role_id, is_default)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (user_id, shop_id) DO UPDATE SET role_id = EXCLUDED.role_id`,
          [crypto.randomUUID(), userId, targetId, role_id, targetId === shopId]
        );
      }
      // Restore active shop RLS context
      await client.query("SELECT set_config('app.current_shop_id', $1, true)", [shopId]);

      await enqueueSync(client, shopId, 'users', userId, 'INSERT', {
        ...user,
        shop_ids: targetShopIds,
      });

      return user;
    });

    return res.status(201).json({ staff: created });
  } catch (err) {
    if (err.statusCode === 409) {
      return res.status(409).json({ error: err.message });
    }
    if (err.statusCode === 403) {
      return res.status(403).json({ error: err.message });
    }
    console.error('createStaff error:', err);
    return res.status(500).json({ error: 'Failed to create staff member' });
  }
}

async function updateStaff(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  const body = req.body || {};

  try {
    const updated = await withShopRls(shopId, async (client) => {
      const existingRes = await client.query(
        `SELECT * FROM users WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [id, shopId]
      );
      if (existingRes.rows.length === 0) return null;
      const curr = existingRes.rows[0];

      const nextRoleId = body.role_id || curr.role_id;
      const nextSalary =
        body.monthly_salary !== undefined
          ? Number(body.monthly_salary) || 0
          : body.base_salary !== undefined
            ? Number(body.base_salary) || 0
            : curr.monthly_salary || curr.base_salary;

      const updateRes = await client.query(
        `UPDATE users
         SET full_name = $1,
             email = $2,
             role_id = $3,
             designation = $4,
             joining_date = COALESCE($5::date, joining_date),
             base_salary = $6,
             monthly_salary = $6,
             emergency_contact = $7,
             address = $8,
             updated_at = NOW()
         WHERE id = $9 AND shop_id = $10
         RETURNING id, shop_id, owner_id, role_id, full_name, username, email, phone,
                   designation, joining_date, base_salary, monthly_salary, emergency_contact, address, is_active`,
        [
          body.full_name !== undefined ? String(body.full_name).trim() : curr.full_name,
          body.email !== undefined ? String(body.email || '').trim() || null : curr.email,
          nextRoleId,
          body.designation !== undefined ? String(body.designation || '').trim() || null : curr.designation,
          body.joining_date || null,
          nextSalary,
          body.emergency_contact !== undefined
            ? String(body.emergency_contact || '').trim() || null
            : curr.emergency_contact,
          body.address !== undefined ? String(body.address || '').trim() || null : curr.address,
          id,
          shopId,
        ]
      );

      if (Array.isArray(body.shop_ids) && body.shop_ids.length > 0) {
        const targetIds = [...new Set([shopId, ...body.shop_ids])];
        for (const targetId of targetIds) {
          await client.query("SELECT set_config('app.current_shop_id', $1, true)", [targetId]);
          await client.query(
            `INSERT INTO user_shop_access (id, user_id, shop_id, role_id, is_default)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (user_id, shop_id) DO UPDATE SET role_id = EXCLUDED.role_id`,
            [crypto.randomUUID(), id, targetId, nextRoleId, targetId === shopId]
          );
        }
        await client.query("SELECT set_config('app.current_shop_id', $1, true)", [shopId]);
      }

      const row = updateRes.rows[0];
      await enqueueSync(client, shopId, 'users', id, 'UPDATE', row);
      return row;
    });

    if (!updated) {
      return res.status(404).json({ error: 'Staff member not found' });
    }
    return res.json({ staff: updated });
  } catch (err) {
    console.error('updateStaff error:', err);
    return res.status(500).json({ error: 'Failed to update staff member' });
  }
}

async function toggleStaffStatus(req, res) {
  const { shop_id: shopId, user_id: currentUserId } = req.user;
  const { id } = req.params;
  const { is_active, confirm_step_1, confirm_step_2 } = req.body || {};

  if (id === currentUserId) {
    return res.status(400).json({ error: 'You cannot deactivate your own account' });
  }
  if (is_active === false && (confirm_step_1 !== true || confirm_step_2 !== true)) {
    return res.status(400).json({ error: 'Dual confirmation (confirm_step_1 and confirm_step_2) is required to deactivate staff' });
  }

  try {
    const updated = await withShopRls(shopId, async (client) => {
      const resUpdate = await client.query(
        `UPDATE users
         SET is_active = COALESCE($1, NOT is_active), updated_at = NOW()
         WHERE id = $2 AND shop_id = $3
         RETURNING id, full_name, is_active`,
        [typeof is_active === 'boolean' ? is_active : null, id, shopId]
      );
      if (resUpdate.rows.length === 0) return null;
      await enqueueSync(client, shopId, 'users', id, 'UPDATE', resUpdate.rows[0]);
      return resUpdate.rows[0];
    });

    if (!updated) {
      return res.status(404).json({ error: 'Staff member not found' });
    }
    return res.json({ staff: updated });
  } catch (err) {
    console.error('toggleStaffStatus error:', err);
    return res.status(500).json({ error: 'Failed to update staff status' });
  }
}

// ----------------------------------------------------------------------------
// 2. Roles & Permissions
// ----------------------------------------------------------------------------

async function listRoles(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const roles = await withShopRls(shopId, async (client) => {
      const result = await client.query(
        `SELECT id, name, description, is_system, shop_id, permissions_json
         FROM roles
         WHERE is_system = TRUE OR shop_id = $1
         ORDER BY is_system DESC, name ASC`,
        [shopId]
      );
      return result.rows;
    });
    return res.json({ roles });
  } catch (err) {
    console.error('listRoles error:', err);
    return res.status(500).json({ error: 'Failed to load roles' });
  }
}

async function createRole(req, res) {
  const { shop_id: shopId } = req.user;
  const { name, description = '', permissions_json = {} } = req.body || {};
  const cleanName = String(name || '').trim().toUpperCase();

  if (!cleanName) {
    return res.status(400).json({ error: 'Role name is required' });
  }

  const roleId = crypto.randomUUID();
  try {
    const role = await withShopRls(shopId, async (client) => {
      const result = await client.query(
        `INSERT INTO roles (id, shop_id, name, description, is_system, permissions, permissions_json)
         VALUES ($1, $2, $3, $4, FALSE, $5::jsonb, $5::jsonb)
         RETURNING id, name, description, is_system, shop_id, permissions_json`,
        [roleId, shopId, cleanName, String(description || '').trim(), JSON.stringify(permissions_json)]
      );
      await enqueueSync(client, shopId, 'roles', roleId, 'INSERT', result.rows[0]);
      return result.rows[0];
    });

    return res.status(201).json({ role });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A role with this name already exists' });
    }
    console.error('createRole error:', err);
    return res.status(500).json({ error: 'Failed to create role' });
  }
}

async function updateRole(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  const { permissions_json, description } = req.body || {};

  if (!permissions_json || typeof permissions_json !== 'object') {
    return res.status(400).json({ error: 'permissions_json object is required' });
  }

  try {
    const role = await withShopRls(shopId, async (client) => {
      const existing = await client.query(
        `SELECT id, name FROM roles WHERE id = $1 AND (is_system = TRUE OR shop_id = $2) LIMIT 1`,
        [id, shopId]
      );
      if (existing.rows.length === 0) return null;

      const result = await client.query(
        `UPDATE roles
         SET permissions_json = $1::jsonb,
             permissions = $1::jsonb,
             description = COALESCE($2, description)
         WHERE id = $3
         RETURNING id, name, description, is_system, shop_id, permissions_json`,
        [JSON.stringify(permissions_json), description ?? null, id]
      );
      await enqueueSync(client, shopId, 'roles', id, 'UPDATE', result.rows[0]);
      return result.rows[0];
    });

    if (!role) {
      return res.status(404).json({ error: 'Role not found' });
    }
    return res.json({ role });
  } catch (err) {
    console.error('updateRole error:', err);
    return res.status(500).json({ error: 'Failed to update role permissions' });
  }
}

// ----------------------------------------------------------------------------
// 3. Attendance
// ----------------------------------------------------------------------------

async function getAttendance(req, res) {
  const { shop_id: shopId, user_id: userId } = req.user;
  const date = String(req.query.date || new Date().toISOString().slice(0, 10));

  try {
    const data = await withShopRls(shopId, async (client) => {
      const rowsRes = await client.query(
        `SELECT u.id AS user_id, u.full_name, u.designation, r.name AS role_name,
                sa.id AS attendance_id, sa.attendance_date, sa.status,
                sa.check_in_at, sa.check_out_at, sa.notes
         FROM users u
         JOIN roles r ON r.id = u.role_id
         LEFT JOIN staff_attendance sa
           ON sa.user_id = u.id AND sa.shop_id = $1 AND sa.attendance_date = $2::date
         WHERE u.shop_id = $1 AND u.is_active = TRUE
         ORDER BY u.full_name ASC`,
        [shopId, date]
      );

      const myRecord = rowsRes.rows.find((row) => row.user_id === userId) || null;
      return { date, records: rowsRes.rows, my_today: myRecord };
    });

    return res.json(data);
  } catch (err) {
    console.error('getAttendance error:', err);
    return res.status(500).json({ error: 'Failed to load attendance' });
  }
}

async function selfCheckInOut(req, res) {
  const { shop_id: shopId, user_id: userId } = req.user;
  const action = String(req.body?.action || 'CHECK_IN').toUpperCase();
  const today = new Date().toISOString().slice(0, 10);

  try {
    const record = await withShopRls(shopId, async (client) => {
      if (action === 'CHECK_OUT') {
        const resOut = await client.query(
          `UPDATE staff_attendance
           SET check_out_at = NOW(), updated_at = NOW()
           WHERE shop_id = $1 AND user_id = $2 AND attendance_date = $3::date
           RETURNING *`,
          [shopId, userId, today]
        );
        if (resOut.rows.length === 0) {
          const err = new Error('Please check in before checking out');
          err.statusCode = 400;
          throw err;
        }
        await enqueueSync(client, shopId, 'staff_attendance', resOut.rows[0].id, 'UPDATE', resOut.rows[0]);
        return resOut.rows[0];
      }

      const attendanceId = crypto.randomUUID();
      const resIn = await client.query(
        `INSERT INTO staff_attendance (id, shop_id, user_id, attendance_date, status, check_in_at, marked_by)
         VALUES ($1, $2, $3, $4::date, 'PRESENT', NOW(), $3)
         ON CONFLICT (shop_id, user_id, attendance_date)
         DO UPDATE SET check_in_at = COALESCE(staff_attendance.check_in_at, NOW()),
                       status = 'PRESENT',
                       updated_at = NOW()
         RETURNING *`,
        [attendanceId, shopId, userId, today]
      );
      await enqueueSync(client, shopId, 'staff_attendance', resIn.rows[0].id, 'INSERT', resIn.rows[0]);
      return resIn.rows[0];
    });

    return res.json({ attendance: record });
  } catch (err) {
    if (err.statusCode === 400) {
      return res.status(400).json({ error: err.message });
    }
    console.error('selfCheckInOut error:', err);
    return res.status(500).json({ error: 'Failed to update attendance' });
  }
}

async function markManualAttendance(req, res) {
  const { shop_id: shopId, user_id: markedBy } = req.user;
  const { user_id, attendance_date, status, notes = '' } = req.body || {};

  if (!user_id || !['PRESENT', 'ABSENT', 'HALF_DAY', 'LATE'].includes(status)) {
    return res.status(400).json({ error: 'user_id and valid status are required' });
  }

  const date = attendance_date || new Date().toISOString().slice(0, 10);
  const attendanceId = crypto.randomUUID();

  try {
    const record = await withShopRls(shopId, async (client) => {
      const resMark = await client.query(
        `INSERT INTO staff_attendance (id, shop_id, user_id, attendance_date, status, marked_by, notes, check_in_at)
         VALUES ($1, $2, $3, $4::date, $5::varchar, $6, $7, CASE WHEN $5::text IN ('PRESENT', 'LATE', 'HALF_DAY') THEN NOW() ELSE NULL END)
         ON CONFLICT (shop_id, user_id, attendance_date)
         DO UPDATE SET status = EXCLUDED.status,
                       marked_by = EXCLUDED.marked_by,
                       notes = EXCLUDED.notes,
                       updated_at = NOW()
         RETURNING *`,
        [attendanceId, shopId, user_id, date, status, markedBy, String(notes || '').trim() || null]
      );
      await enqueueSync(client, shopId, 'staff_attendance', resMark.rows[0].id, 'INSERT', resMark.rows[0]);
      return resMark.rows[0];
    });

    return res.json({ attendance: record });
  } catch (err) {
    console.error('markManualAttendance error:', err);
    return res.status(500).json({ error: 'Failed to mark attendance' });
  }
}

// ----------------------------------------------------------------------------
// 4. Leaves
// ----------------------------------------------------------------------------

async function listLeaves(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const leaves = await withShopRls(shopId, async (client) => {
      const resLeaves = await client.query(
        `SELECT sl.*, u.full_name, u.designation, r.name AS role_name
         FROM staff_leaves sl
         JOIN users u ON u.id = sl.user_id
         JOIN roles r ON r.id = u.role_id
         WHERE sl.shop_id = $1
         ORDER BY sl.created_at DESC`,
        [shopId]
      );
      return resLeaves.rows;
    });
    return res.json({ leaves });
  } catch (err) {
    console.error('listLeaves error:', err);
    return res.status(500).json({ error: 'Failed to load leave requests' });
  }
}

async function applyLeave(req, res) {
  const { shop_id: shopId, user_id: currentUserId } = req.user;
  const { user_id, leave_type = 'CASUAL', from_date, to_date, reason } = req.body || {};

  if (!from_date || !to_date || !String(reason || '').trim()) {
    return res.status(400).json({ error: 'from_date, to_date, and reason are required' });
  }

  const leaveId = crypto.randomUUID();
  const targetUserId = user_id || currentUserId;

  try {
    const leave = await withShopRls(shopId, async (client) => {
      const resLeave = await client.query(
        `INSERT INTO staff_leaves (id, shop_id, user_id, leave_type, from_date, to_date, reason, status)
         VALUES ($1, $2, $3, $4, $5::date, $6::date, $7, 'PENDING')
         RETURNING *`,
        [leaveId, shopId, targetUserId, leave_type, from_date, to_date, String(reason).trim()]
      );
      await enqueueSync(client, shopId, 'staff_leaves', leaveId, 'INSERT', resLeave.rows[0]);
      return resLeave.rows[0];
    });
    return res.status(201).json({ leave });
  } catch (err) {
    console.error('applyLeave error:', err);
    return res.status(500).json({ error: 'Failed to submit leave request' });
  }
}

async function updateLeaveStatus(req, res) {
  const { shop_id: shopId, user_id: reviewedBy } = req.user;
  const { id } = req.params;
  const { status } = req.body || {};

  if (!['APPROVED', 'REJECTED'].includes(status)) {
    return res.status(400).json({ error: 'Status must be APPROVED or REJECTED' });
  }

  try {
    const leave = await withShopRls(shopId, async (client) => {
      const resUpdate = await client.query(
        `UPDATE staff_leaves
         SET status = $1, reviewed_by = $2, reviewed_at = NOW(), updated_at = NOW()
         WHERE id = $3 AND shop_id = $4
         RETURNING *`,
        [status, reviewedBy, id, shopId]
      );
      if (resUpdate.rows.length === 0) return null;
      await enqueueSync(client, shopId, 'staff_leaves', id, 'UPDATE', resUpdate.rows[0]);
      return resUpdate.rows[0];
    });

    if (!leave) {
      return res.status(404).json({ error: 'Leave request not found' });
    }
    return res.json({ leave });
  } catch (err) {
    console.error('updateLeaveStatus error:', err);
    return res.status(500).json({ error: 'Failed to update leave status' });
  }
}

// ----------------------------------------------------------------------------
// 5. Monthly Salaries (Expense + Ledger Entry + Salary Slip)
// ----------------------------------------------------------------------------

async function listSalaries(req, res) {
  const { shop_id: shopId } = req.user;
  const month = String(req.query.month || new Date().toISOString().slice(0, 7));

  try {
    const data = await withShopRls(shopId, async (client) => {
      const salariesRes = await client.query(
        `SELECT ss.*, u.full_name, u.designation, u.phone, r.name AS role_name
         FROM staff_salaries ss
         JOIN users u ON u.id = ss.user_id
         JOIN roles r ON r.id = u.role_id
         WHERE ss.shop_id = $1 AND ss.salary_month = $2
         ORDER BY ss.created_at DESC`,
        [shopId, month]
      );
      return { month, salaries: salariesRes.rows };
    });
    return res.json(data);
  } catch (err) {
    console.error('listSalaries error:', err);
    return res.status(500).json({ error: 'Failed to load salaries' });
  }
}

async function paySalary(req, res) {
  const { shop_id: shopId, user_id: paidBy, firm_id: tokenFirmId } = req.user;
  const {
    user_id,
    salary_month,
    base_salary,
    advance_amount = 0,
    deductions = 0,
    payment_mode = 'CASH',
    notes = '',
  } = req.body || {};

  if (!user_id || !salary_month || base_salary === undefined) {
    return res.status(400).json({ error: 'user_id, salary_month (YYYY-MM), and base_salary are required' });
  }

  const base = Number(base_salary) || 0;
  const advance = Number(advance_amount) || 0;
  const deduct = Number(deductions) || 0;
  const netPayable = base - advance - deduct;

  if (netPayable <= 0) {
    return res.status(400).json({ error: 'Net payable salary must be greater than 0' });
  }
  if (!['CASH', 'UPI', 'BANK_TRANSFER'].includes(payment_mode)) {
    return res.status(400).json({ error: 'payment_mode must be CASH, UPI, or BANK_TRANSFER' });
  }

  try {
    const salaryRecord = await withShopRls(shopId, async (client) => {
      const firmId = await resolveActiveFirmId(client, shopId, tokenFirmId);
      if (!firmId) {
        const err = new Error('No active firm found for this shop');
        err.statusCode = 400;
        throw err;
      }

      const staffRes = await client.query(
        `SELECT full_name FROM users WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [user_id, shopId]
      );
      if (staffRes.rows.length === 0) {
        const err = new Error('Staff member not found');
        err.statusCode = 404;
        throw err;
      }
      const staffName = staffRes.rows[0].full_name;

      // Resolve account for firm
      const accRes = await client.query(
        `SELECT id FROM accounts WHERE shop_id = $1 AND firm_id = $2 ORDER BY created_at ASC LIMIT 1`,
        [shopId, firmId]
      );
      let accountId = accRes.rows[0]?.id;
      if (!accountId) {
        accountId = crypto.randomUUID();
        await client.query(
          `INSERT INTO accounts (id, shop_id, firm_id, name, account_name, account_type, opening_balance, current_balance, is_default)
           VALUES ($1, $2, $3, 'Main Cash Counter', 'Main Cash Counter', 'CASH', 0, 0, TRUE)`,
          [accountId, shopId, firmId]
        );
      }

      const expenseId = crypto.randomUUID();
      const description = `Salary for ${staffName} (${salary_month})`;
      const now = new Date();
      const fyStart = now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1;
      const financialYear = `${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`;

      // 1. Create Expense entry
      await client.query(
        `INSERT INTO expenses (id, shop_id, firm_id, account_id, expense_date, category, amount, total_amount, payment_mode, description, created_by)
         VALUES ($1, $2, $3, $4, CURRENT_DATE, 'Staff Salary', $5, $5, $6, $7, $8)`,
        [expenseId, shopId, firmId, accountId, netPayable, payment_mode, description, paidBy]
      );

      // 2. Create Ledger entry
      const ledgerId = crypto.randomUUID();
      await client.query(
        `INSERT INTO ledger_entries (id, shop_id, firm_id, account_id, financial_year, party_type, party_id, entry_date, reference_type, reference_id, debit_amount, credit_amount, description, narration)
         VALUES ($1, $2, $3, $4, $5, 'ACCOUNT', $4, CURRENT_DATE, 'STAFF_SALARY', $6, $7, 0, $8, $8)`,
        [ledgerId, shopId, firmId, accountId, financialYear, expenseId, netPayable, description]
      );

      // 3. Create Staff Salary record
      const salaryId = crypto.randomUUID();
      const salRes = await client.query(
        `INSERT INTO staff_salaries (
           id, shop_id, firm_id, user_id, salary_month, base_salary, advance_amount, deductions,
           payment_mode, payment_date, expense_id, notes, paid_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_DATE, $10, $11, $12)
         RETURNING *`,
        [
          salaryId,
          shopId,
          firmId,
          user_id,
          salary_month,
          base,
          advance,
          deduct,
          payment_mode,
          expenseId,
          String(notes || '').trim() || null,
          paidBy,
        ]
      );

      const salary = salRes.rows[0];
      await enqueueSync(client, shopId, 'staff_salaries', salaryId, 'INSERT', salary);
      return salary;
    });

    return res.status(201).json({ salary: salaryRecord });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Salary already paid for this staff member in the selected month' });
    }
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('paySalary error:', err);
    return res.status(500).json({ error: 'Failed to process salary payment' });
  }
}

// ----------------------------------------------------------------------------
// 6. Active Devices & Force Logout
// ----------------------------------------------------------------------------

async function listDevices(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const devices = await withShopRls(shopId, async (client) => {
      const resDev = await client.query(
        `SELECT ud.*, u.full_name, r.name AS role_name
         FROM user_devices ud
         JOIN users u ON u.id = ud.user_id
         JOIN roles r ON r.id = u.role_id
         WHERE ud.shop_id = $1
         ORDER BY ud.is_active DESC, ud.last_login_at DESC
         LIMIT 25`,
        [shopId]
      );
      return resDev.rows;
    });
    return res.json({ devices });
  } catch (err) {
    console.error('listDevices error:', err);
    return res.status(500).json({ error: 'Failed to load active devices' });
  }
}

async function forceLogoutDevice(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  try {
    const device = await withShopRls(shopId, async (client) => {
      const resOut = await client.query(
        `UPDATE user_devices
         SET is_active = FALSE, logged_out_at = NOW()
         WHERE id = $1 AND shop_id = $2
         RETURNING *`,
        [id, shopId]
      );
      if (resOut.rows.length === 0) return null;
      await enqueueSync(client, shopId, 'user_devices', id, 'UPDATE', resOut.rows[0]);
      return resOut.rows[0];
    });

    if (!device) {
      return res.status(404).json({ error: 'Device session not found' });
    }
    return res.json({ device });
  } catch (err) {
    console.error('forceLogoutDevice error:', err);
    return res.status(500).json({ error: 'Failed to force logout device' });
  }
}

// ----------------------------------------------------------------------------
// 7. Ownership Transfer
// ----------------------------------------------------------------------------

async function requestOwnershipTransfer(req, res) {
  const { shop_id: shopId, owner_id: fromOwnerId, role } = req.user;
  const { to_mobile, to_name } = req.body || {};

  if (role !== 'OWNER') {
    return res.status(403).json({ error: 'Only the shop Owner can request ownership transfer' });
  }
  if (!MOBILE_REGEX.test(String(to_mobile || '').trim()) || !String(to_name || '').trim()) {
    return res.status(400).json({ error: 'Valid 10-digit mobile and new owner name are required' });
  }

  const transferId = crypto.randomUUID();
  try {
    const transfer = await withShopRls(shopId, async (client) => {
      const resTransfer = await client.query(
        `INSERT INTO ownership_transfers (id, shop_id, from_owner_id, to_mobile, to_name, status)
         VALUES ($1, $2, $3, $4, $5, 'PENDING')
         RETURNING *`,
        [transferId, shopId, fromOwnerId, String(to_mobile).trim(), String(to_name).trim()]
      );
      await enqueueSync(client, shopId, 'ownership_transfers', transferId, 'INSERT', resTransfer.rows[0]);
      return resTransfer.rows[0];
    });

    return res.status(201).json({ transfer });
  } catch (err) {
    console.error('requestOwnershipTransfer error:', err);
    return res.status(500).json({ error: 'Failed to submit ownership transfer request' });
  }
}

async function getStaffPayroll(req, res) {
  const { shop_id: shopId } = req.user;
  const month = String(req.query.month || new Date().toISOString().slice(0, 7)).slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return res.status(400).json({ error: 'month must be YYYY-MM' });
  }

  const [yr, mo] = month.split('-').map(Number);
  const daysInMonth = new Date(yr, mo, 0).getDate() || 30;

  try {
    const data = await withShopRls(shopId, async (client) => {
      const staffRes = await client.query(
        `SELECT u.id, u.full_name, u.phone, u.designation, r.name AS role_name,
                COALESCE(NULLIF(u.monthly_salary, 0), u.base_salary, 0)::numeric(12,2) AS base_salary
         FROM users u
         JOIN roles r ON r.id = u.role_id
         WHERE u.shop_id = $1 AND u.is_active = TRUE
         ORDER BY u.full_name ASC`,
        [shopId]
      );

      const attRes = await client.query(
        `SELECT user_id,
                COUNT(*) FILTER (WHERE status = 'PRESENT')::int AS present_days,
                COUNT(*) FILTER (WHERE status = 'HALF_DAY')::int AS half_days,
                COUNT(*) FILTER (WHERE status = 'ABSENT')::int AS absent_days,
                COUNT(*) FILTER (WHERE status = 'LEAVE')::int AS leave_days
         FROM staff_attendance
         WHERE shop_id = $1 AND TO_CHAR(attendance_date, 'YYYY-MM') = $2
         GROUP BY user_id`,
        [shopId, month]
      );
      const attMap = new Map(attRes.rows.map((r) => [r.user_id, r]));

      const payRes = await client.query(
        `SELECT user_id,
                COALESCE(SUM(CASE WHEN payment_type = 'ADVANCE' THEN amount ELSE 0 END), 0)::numeric(12,2) AS total_advance,
                COALESCE(SUM(CASE WHEN payment_type = 'SALARY' THEN amount ELSE 0 END), 0)::numeric(12,2) AS salary_paid
         FROM staff_payments
         WHERE shop_id = $1 AND salary_month = $2
         GROUP BY user_id`,
        [shopId, month]
      );
      const payMap = new Map(payRes.rows.map((r) => [r.user_id, r]));

      const recentPaymentsRes = await client.query(
        `SELECT sp.*, u.full_name AS staff_name, p.full_name AS paid_by_name
         FROM staff_payments sp
         JOIN users u ON u.id = sp.user_id
         LEFT JOIN users p ON p.id = sp.paid_by
         WHERE sp.shop_id = $1 AND sp.salary_month = $2
         ORDER BY sp.created_at DESC
         LIMIT 50`,
        [shopId, month]
      );

      const payroll = staffRes.rows.map((s) => {
        const baseSalary = Number(s.base_salary || 0);
        const att = attMap.get(s.id) || { present_days: 0, half_days: 0, absent_days: 0, leave_days: 0 };
        const pay = payMap.get(s.id) || { total_advance: 0, salary_paid: 0 };
        const payableDays = att.present_days + att.half_days * 0.5 + att.leave_days;
        const earnedSalary = Number(((baseSalary / daysInMonth) * payableDays).toFixed(2));
        const totalAdvance = Number(pay.total_advance || 0);
        const salaryPaid = Number(pay.salary_paid || 0);
        const netPayable = Number((earnedSalary - totalAdvance - salaryPaid).toFixed(2));
        const overAdvanceAmount = Number(Math.max(0, totalAdvance - earnedSalary).toFixed(2));

        let statusLabel = 'SETTLED';
        let payoutReason = 'Salary fully settled for this cycle.';
        if (overAdvanceAmount > 0) {
          statusLabel = 'OVER_ADVANCE';
          payoutReason = `Advance taken (₹${totalAdvance.toLocaleString('en-IN')}) exceeds earned salary (₹${earnedSalary.toLocaleString('en-IN')}) by ₹${overAdvanceAmount.toLocaleString('en-IN')} — ₹${overAdvanceAmount.toLocaleString('en-IN')} excess advance carried forward to next cycle`;
        } else if (netPayable > 0) {
          statusLabel = 'PAYABLE';
          payoutReason = `Net payable ₹${netPayable.toLocaleString('en-IN')} after deducting ₹${totalAdvance.toLocaleString('en-IN')} advance and ₹${salaryPaid.toLocaleString('en-IN')} paid`;
        } else if (netPayable < 0) {
          statusLabel = 'OVERPAID';
          payoutReason = `Total paid + advance (₹${(totalAdvance + salaryPaid).toLocaleString('en-IN')}) exceeds earned salary (₹${earnedSalary.toLocaleString('en-IN')}) by ₹${Math.abs(netPayable).toLocaleString('en-IN')}`;
        }

        return {
          user_id: s.id,
          full_name: s.full_name,
          phone: s.phone,
          designation: s.designation,
          role_name: s.role_name,
          base_salary: baseSalary,
          present_days: att.present_days,
          half_days: att.half_days,
          absent_days: att.absent_days,
          leave_days: att.leave_days,
          days_in_month: daysInMonth,
          earned_salary: earnedSalary,
          total_advance: totalAdvance,
          total_advance_taken: totalAdvance,
          salary_paid: salaryPaid,
          net_payable: netPayable,
          remaining_balance: netPayable,
          over_advance_amount: overAdvanceAmount,
          status_label: statusLabel,
          payout_reason: payoutReason,
        };
      });

      const formattedPayments = recentPaymentsRes.rows.map((p) => {
        const rawNotes = String(p.notes || '');
        const tagMatch = rawNotes.match(/^\[(ADVANCE|SALARY_PAYOUT|ADVANCE_ADJUSTMENT|BONUS)\]\s*(.*)$/);
        const entryType = tagMatch ? tagMatch[1] : p.payment_type === 'ADVANCE' ? 'ADVANCE' : 'SALARY_PAYOUT';
        const reason = tagMatch ? tagMatch[2] : rawNotes;
        return {
          ...p,
          entry_type: entryType,
          reason,
        };
      });

      return { month, days_in_month: daysInMonth, payroll, payments: formattedPayments };
    });

    return res.json(data);
  } catch (err) {
    console.error('getStaffPayroll error:', err);
    return res.status(500).json({ error: 'Failed to load staff payroll' });
  }
}

async function recordStaffPayment(req, res) {
  const { shop_id: shopId, user_id: paidBy, role } = req.user;
  if (!['OWNER', 'MANAGER'].includes(role)) {
    return res.status(403).json({ error: 'Forbidden: Owner or Manager required to record staff payments' });
  }

  const {
    user_id,
    payment_type = 'ADVANCE',
    entry_type,
    amount,
    payment_mode = 'CASH',
    salary_month = new Date().toISOString().slice(0, 7),
    payment_date = new Date().toISOString().slice(0, 10),
    reason = '',
    notes = '',
    confirm_step_1,
    confirm_step_2,
  } = req.body || {};

  if (confirm_step_1 !== true || confirm_step_2 !== true) {
    return res.status(400).json({ error: 'Dual confirmation (confirm_step_1 and confirm_step_2) is required to record staff payment' });
  }

  const requestedEntry = String(entry_type || payment_type || 'ADVANCE').trim().toUpperCase();
  const normalizedEntryType = ['ADVANCE', 'SALARY_PAYOUT', 'ADVANCE_ADJUSTMENT', 'BONUS'].includes(requestedEntry)
    ? requestedEntry
    : requestedEntry === 'SALARY'
      ? 'SALARY_PAYOUT'
      : '';
  const pType = normalizedEntryType === 'ADVANCE' ? 'ADVANCE' : normalizedEntryType ? 'SALARY' : '';
  const pMode = String(payment_mode).trim().toUpperCase();
  const numAmount = Number(amount);

  if (!user_id || !pType || !['CASH', 'UPI', 'BANK'].includes(pMode)) {
    return res.status(400).json({ error: 'Valid user_id, payment_type/entry_type, and payment_mode (CASH/UPI/BANK) are required' });
  }
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    return res.status(400).json({ error: 'amount must be greater than 0' });
  }

  const cleanReason = String(reason || notes || '').trim();
  const storedNotes = `[${normalizedEntryType}] ${cleanReason}`.trim();

  const paymentId = crypto.randomUUID();
  try {
    const payment = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `INSERT INTO staff_payments (
           id, shop_id, user_id, payment_type, amount, payment_mode, salary_month, payment_date, notes, paid_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9, $10)
         RETURNING *`,
        [paymentId, shopId, user_id, pType, numAmount, pMode, String(salary_month).slice(0, 7), payment_date, storedNotes, paidBy]
      );
      await enqueueSync(client, shopId, 'staff_payments', paymentId, 'INSERT', r.rows[0]);
      return {
        ...r.rows[0],
        entry_type: normalizedEntryType,
        reason: cleanReason,
      };
    });

    return res.status(201).json({ payment });
  } catch (err) {
    console.error('recordStaffPayment error:', err);
    return res.status(500).json({ error: 'Failed to record staff payment' });
  }
}

async function deleteStaff(req, res) {
  const { shop_id: shopId, user_id: currentUserId } = req.user;
  const { id } = req.params;
  const { confirm_step_1, confirm_step_2 } = req.body || {};

  if (id === currentUserId) {
    return res.status(400).json({ error: 'You cannot delete your own account' });
  }
  if (confirm_step_1 !== true || confirm_step_2 !== true) {
    return res.status(400).json({ error: 'Dual confirmation (confirm_step_1 and confirm_step_2) is required to remove staff' });
  }

  try {
    const removed = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `UPDATE users SET is_active = FALSE, updated_at = NOW()
         WHERE id = $1 AND shop_id = $2
         RETURNING id, full_name, is_active`,
        [id, shopId]
      );
      if (r.rows.length === 0) return null;
      await enqueueSync(client, shopId, 'users', id, 'UPDATE', r.rows[0]);
      return r.rows[0];
    });
    if (!removed) return res.status(404).json({ error: 'Staff member not found' });
    return res.json({ staff: removed });
  } catch (err) {
    console.error('deleteStaff error:', err);
    return res.status(500).json({ error: 'Failed to remove staff member' });
  }
}

async function uploadStaffPhoto(req, res) {
  const { shop_id: shopId, user_id: actorUserId } = req.user;
  const staffId = String(req.params.id || '').trim();
  if (!UUID_REGEX.test(staffId)) {
    return res.status(400).json({ error: 'Invalid staff id' });
  }
  if (!req.file) {
    return res.status(400).json({ error: 'Please select an image file (JPG, PNG, or WEBP).' });
  }
  try {
    const photoUrl = await withShopRls(shopId, async (client) => {
      const access = await getUserAccessContext(client, actorUserId);
      if (!access.isOwner && !access.permissions?.all && !access.permissions?.staff?.manage_staff) {
        const err = new Error('Forbidden: you do not have permission to update staff photo');
        err.statusCode = 403;
        throw err;
      }
      const cur = await client.query(
        `SELECT profile_photo_url FROM users WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [staffId, shopId]
      );
      if (cur.rows.length === 0) {
        const err = new Error('Staff member not found');
        err.statusCode = 404;
        throw err;
      }
      const savedUrl = saveAvatarFile({
        rolePrefix: 'staff',
        entityId: staffId,
        buffer: req.file.buffer,
        mimeType: req.file.mimetype,
        previousPhotoUrl: cur.rows[0].profile_photo_url,
      });
      await client.query(
        `UPDATE users SET profile_photo_url = $1, updated_at = NOW() WHERE id = $2 AND shop_id = $3`,
        [savedUrl, staffId, shopId]
      );
      return savedUrl;
    });
    return res.json({ profile_photo_url: photoUrl });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('uploadStaffPhoto error:', err);
    return res.status(500).json({ error: 'Failed to upload staff photo' });
  }
}

async function updateStaffDiscountSettings(req, res) {
  const { shop_id: shopId } = req.user;
  const staffId = String(req.params.id || '').trim();
  if (!UUID_REGEX.test(staffId)) {
    return res.status(400).json({ error: 'Invalid staff id' });
  }
  const limitType = String(req.body?.discount_limit_type || 'PERCENT').trim().toUpperCase();
  const limitValue = Number(req.body?.discount_limit_value);

  if (!['PERCENT', 'AMOUNT'].includes(limitType)) {
    return res.status(400).json({ error: 'discount_limit_type must be PERCENT or AMOUNT' });
  }
  if (!Number.isFinite(limitValue) || limitValue < 0 || (limitType === 'PERCENT' && limitValue > 100)) {
    return res.status(400).json({
      error: limitType === 'PERCENT'
        ? 'Percentage discount limit must be between 0 and 100'
        : 'Money discount limit must be 0 or greater',
    });
  }

  try {
    const updated = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `UPDATE users
         SET discount_limit_type = $1,
             discount_limit_value = $2,
             updated_at = NOW()
         WHERE id = $3 AND shop_id = $4
         RETURNING id, full_name, discount_limit_type, discount_limit_value`,
        [limitType, limitValue, staffId, shopId]
      );
      return r.rows[0] || null;
    });
    if (!updated) {
      return res.status(404).json({ error: 'Staff member not found' });
    }
    return res.json({ ok: true, staff: updated });
  } catch (err) {
    console.error('updateStaffDiscountSettings error:', err);
    return res.status(500).json({ error: 'Failed to update staff discount settings' });
  }
}

module.exports = {
  listStaff,
  createStaff,
  updateStaff,
  deleteStaff,
  toggleStaffStatus,
  uploadStaffPhoto,
  updateStaffDiscountSettings,
  listRoles,
  createRole,
  updateRole,
  getAttendance,
  selfCheckInOut,
  markManualAttendance,
  listLeaves,
  applyLeave,
  updateLeaveStatus,
  listSalaries,
  paySalary,
  getStaffPayroll,
  recordStaffPayment,
  listDevices,
  forceLogoutDevice,
  requestOwnershipTransfer,
};
