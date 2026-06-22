const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// ==========================================
// DATABASE SETUP (SQLITE & POSTGRESQL HYBRID)
// ==========================================
const usePostgres = !!process.env.DATABASE_URL;
let db = null;
let pgClient = null;

if (usePostgres) {
  const { Client } = require('pg');
  pgClient = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
  });
  pgClient.connect((err) => {
    if (err) {
      console.error('Error connecting to PostgreSQL:', err.message);
    } else {
      console.log('Connected to PostgreSQL database.');
      initDatabase();
    }
  });
} else {
  const sqlite3 = require('sqlite3').verbose();
  const dbPath = path.join(__dirname, 'crm.db');
  db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
      console.error('Error opening crm.db:', err.message);
    } else {
      console.log('Connected to crm.db SQLite database.');
      initDatabase();
    }
  });
}

function translateQuery(query) {
  if (!usePostgres) return query;
  let index = 1;
  return query.replace(/\?/g, () => `$${index++}`);
}

async function initDatabase() {
  try {
    // 1. Meta Credentials table
    await dbRun(`
      CREATE TABLE IF NOT EXISTS meta_config (
        id INTEGER PRIMARY KEY,
        appId TEXT,
        appSecret TEXT,
        verifyToken TEXT,
        connectedPages TEXT
      )
    `);

    // 2. Forms & Campaigns table
    await dbRun(`
      CREATE TABLE IF NOT EXISTS forms (
        id TEXT PRIMARY KEY,
        name TEXT,
        platform TEXT,
        fields TEXT
      )
    `);

    // 3. Field Mapping table
    await dbRun(`
      CREATE TABLE IF NOT EXISTS field_mappings (
        formId TEXT PRIMARY KEY,
        mappings TEXT
      )
    `);

    // 4. Sales Reps table
    await dbRun(`
      CREATE TABLE IF NOT EXISTS sales_reps (
        id TEXT PRIMARY KEY,
        name TEXT,
        email TEXT,
        activeLeads INTEGER DEFAULT 0
      )
    `);

    // 5. Leads Table
    await dbRun(`
      CREATE TABLE IF NOT EXISTS leads (
        id TEXT PRIMARY KEY,
        firstName TEXT,
        lastName TEXT,
        fullName TEXT,
        email TEXT,
        phone TEXT,
        status TEXT,
        capturedAt TEXT,
        slaExpiresAt TEXT,
        slaAlertSent INTEGER DEFAULT 0,
        contactedAt TEXT,
        responseTimeMs INTEGER,
        customFields TEXT,
        assignedRep TEXT,
        attribution TEXT,
        tags TEXT,
        messages TEXT,
        notes TEXT,
        platform TEXT,
        is_duplicate INTEGER DEFAULT 0
      )
    `);

    // 6. Scheduled Messages table
    await dbRun(`
      CREATE TABLE IF NOT EXISTS scheduled_messages (
        id TEXT PRIMARY KEY,
        leadId TEXT,
        text TEXT,
        sendAt TEXT,
        sent INTEGER DEFAULT 0
      )
    `);

    // 7. System Logs Table
    await dbRun(`
      CREATE TABLE IF NOT EXISTS system_logs (
        id TEXT PRIMARY KEY,
        timestamp TEXT,
        type TEXT,
        message TEXT,
        details TEXT
      )
    `);

    await seedDefaultData();
  } catch (err) {
    console.error('Error during database initialization:', err.message);
  }
}

async function seedDefaultData() {
  try {
    // Check if config exists
    const configRow = await dbGet("SELECT COUNT(*) as count FROM meta_config");
    const configCount = configRow ? parseInt(configRow.count || configRow.COUNT || 0) : 0;
    if (configCount === 0) {
      const defaultPages = JSON.stringify([
        { id: "p_1", name: "Alpha Real Estate", platform: "Facebook", connectedAt: "2026-06-20T12:00:00Z" },
        { id: "p_2", name: "Omega Fitness IG", platform: "Instagram", connectedAt: "2026-06-20T12:05:00Z" }
      ]);
      await dbRun(
        "INSERT INTO meta_config (id, appId, appSecret, verifyToken, connectedPages) VALUES (?, ?, ?, ?, ?)",
        [1, "1657098732238884", "8ef3a9d20c570b925b302195dfb4a0a1", "DS_AUTOMATION_VERIFY_TOKEN_2026", defaultPages]
      );
    }

    // Check if forms exist
    const formsRow = await dbGet("SELECT COUNT(*) as count FROM forms");
    const formsCount = formsRow ? parseInt(formsRow.count || formsRow.COUNT || 0) : 0;
    if (formsCount === 0) {
      const form1Fields = JSON.stringify([
        { id: "fn", label: "What is your Full Name?", type: "text" },
        { id: "em", label: "What is your Email?", type: "email" },
        { id: "ph", label: "What is your Contact Number?", type: "tel" },
        { id: "q1", label: "When are you planning to buy?", type: "select", options: ["Immediate", "1-3 Months", "Just Browsing"] }
      ]);
      const form2Fields = JSON.stringify([
        { id: "name", label: "Your Name", type: "text" },
        { id: "email", label: "Your Email Address", type: "email" },
        { id: "phone", label: "Mobile No", type: "tel" },
        { id: "goal", label: "Main fitness goal?", type: "text" }
      ]);

      await dbRun("INSERT INTO forms (id, name, platform, fields) VALUES (?, ?, ?, ?)", ["f_101", "Condos VIP Promo", "Facebook", form1Fields]);
      await dbRun("INSERT INTO forms (id, name, platform, fields) VALUES (?, ?, ?, ?)", ["f_102", "Summer Shred Challenge", "Instagram", form2Fields]);
    }

    // Check if mappings exist
    const mappingsRow = await dbGet("SELECT COUNT(*) as count FROM field_mappings");
    const mappingsCount = mappingsRow ? parseInt(mappingsRow.count || mappingsRow.COUNT || 0) : 0;
    if (mappingsCount === 0) {
      await dbRun("INSERT INTO field_mappings (formId, mappings) VALUES (?, ?)", [
        "f_101",
        JSON.stringify({ fullName: "fn", email: "em", phone: "ph", custom: { buyTimeframe: "q1" } })
      ]);
      await dbRun("INSERT INTO field_mappings (formId, mappings) VALUES (?, ?)", [
        "f_102",
        JSON.stringify({ fullName: "name", email: "email", phone: "phone", custom: { fitnessGoal: "goal" } })
      ]);
    }

    // Check if reps exist
    const repsRow = await dbGet("SELECT COUNT(*) as count FROM sales_reps");
    const repsCount = repsRow ? parseInt(repsRow.count || repsRow.COUNT || 0) : 0;
    if (repsCount === 0) {
      await dbRun("INSERT INTO sales_reps (id, name, email, activeLeads) VALUES (?, ?, ?, ?)", ["rep_1", "Sarah Connor", "sarah@skynet-leads.com", 0]);
      await dbRun("INSERT INTO sales_reps (id, name, email, activeLeads) VALUES (?, ?, ?, ?)", ["rep_2", "John Connor", "john@skynet-leads.com", 0]);
    }
  } catch (err) {
    console.error('Error during database seeding:', err.message);
  }
}

// ==========================================
// DB HELPERS (PROMISIFIED)
// ==========================================
function dbGet(query, params = []) {
  if (usePostgres) {
    const pgQuery = translateQuery(query);
    return pgClient.query(pgQuery, params).then(res => res.rows[0] || null);
  } else {
    return new Promise((resolve, reject) => {
      db.get(query, params, (err, row) => {
        if (err) reject(err);
        else resolve(row);
      });
    });
  }
}

function dbAll(query, params = []) {
  if (usePostgres) {
    const pgQuery = translateQuery(query);
    return pgClient.query(pgQuery, params).then(res => res.rows);
  } else {
    return new Promise((resolve, reject) => {
      db.all(query, params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });
  }
}

function dbRun(query, params = []) {
  if (usePostgres) {
    const pgQuery = translateQuery(query);
    return pgClient.query(pgQuery, params);
  } else {
    return new Promise((resolve, reject) => {
      db.run(query, params, function (err) {
        if (err) reject(err);
        else resolve(this);
      });
    });
  }
}

// Log Event helper
async function logEvent(type, message, details = '') {
  const id = 'log_' + Math.random().toString(36).substr(2, 9);
  const timestamp = new Date().toISOString();
  await dbRun(
    "INSERT INTO system_logs (id, timestamp, type, message, details) VALUES (?, ?, ?, ?, ?)",
    [id, timestamp, type, message, details]
  );
  console.log(`[${type}] ${message}`);
}

// ==========================================
// BUSINESS LOGIC: AUTOMATIC ASSIGNMENT & SLA
// ==========================================
async function assignRepRoundRobin() {
  const reps = await dbAll("SELECT * FROM sales_reps ORDER BY activeLeads ASC, id ASC");
  if (reps.length === 0) {
    return { id: "unassigned", name: "Unassigned Queue", email: "unassigned@crm.com" };
  }
  const assigned = reps[0];
  await dbRun("UPDATE sales_reps SET activeLeads = activeLeads + 1 WHERE id = ?", [assigned.id]);
  return assigned;
}

// Check and mark duplicate leads
async function checkDuplicateLead(email, phone) {
  if (!email && !phone) return false;
  
  let duplicate = null;
  if (email) {
    duplicate = await dbGet("SELECT id FROM leads WHERE email = ? LIMIT 1", [email]);
  }
  if (!duplicate && phone) {
    duplicate = await dbGet("SELECT id FROM leads WHERE phone = ? LIMIT 1", [phone]);
  }
  return duplicate ? true : false;
}

// Send real-time notifications (Email/SMS simulation logs)
async function sendLeadNotifications(lead, rep) {
  try {
    // Generate simulated notification details
    await logEvent('NOTIF_EMAIL_SENT', `✉️ Notification Email sent to Sales Rep: ${rep.name} (${rep.email}) about new lead ${lead.fullName}.`);
    await logEvent('NOTIF_SMS_SENT', `📱 SMS Notification sent to ${rep.name} for lead ${lead.fullName} (${lead.phone || 'no phone'}).`);
    
    console.log(`[ALERT] Notification dispatched to Sales Rep: ${rep.name} (${rep.email})`);
  } catch (err) {
    console.error('Notification dispatcher failed:', err.message);
  }
}

// Direct Pabbly / Custom Webhook integration route
app.post(['/api/leads', '/api/leads/'], async (req, res) => {
  try {
    const body = req.body || {};
    
    // Smart mapping to accept synonyms and capitalization variations
    const name = body.name || body.Name || body.fullName || body.FullName || body.fullname || '';
    const email = body.email || body.Email || body.emailAddress || body.EmailAddress || '';
    const phone = body.phone || body.Phone || body.number || body.Number || body.mobile || body.Mobile || body.contact || body.Contact || '';
    const source = body.source || body.Source || body.platform || body.Platform || 'Instagram';

    await logEvent('API_LEAD_RECEIVED', `Lead payload received via direct API/Pabbly integration: ${name}`, JSON.stringify(req.body));

    if (!name) {
      return res.status(400).json({ status: 'error', message: 'Name is a required field' });
    }

    const platform = (source && source.toLowerCase().includes('instagram')) ? 'Instagram' : 'Facebook';
    
    // Check duplicate
    const isDup = await checkDuplicateLead(email, phone);

    // Round Robin rep assignment
    const assignedRep = await assignRepRoundRobin();

    // Create CRM Lead
    const newLeadId = 'lead_' + Math.random().toString(36).substr(2, 9);
    const capturedTime = new Date().toISOString();
    
    // SLA set to 2 hours
    const slaExpires = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

    const leadRecord = {
      id: newLeadId,
      firstName: name.split(' ')[0] || '',
      lastName: name.split(' ').slice(1).join(' ') || '',
      fullName: name,
      email: email || '',
      phone: phone || '',
      status: 'New',
      capturedAt: capturedTime,
      slaExpiresAt: slaExpires,
      slaAlertSent: 0,
      contactedAt: null,
      responseTimeMs: null,
      customFields: JSON.stringify({}),
      assignedRep: JSON.stringify(assignedRep),
      attribution: JSON.stringify([{ campaignId: 'pabbly_integration', formId: 'pabbly_form' }]),
      tags: JSON.stringify([platform === 'Facebook' ? 'Meta FB Lead' : 'Meta IG Lead', 'Pabbly']),
      messages: JSON.stringify([]),
      notes: JSON.stringify([{ timestamp: capturedTime, text: `Lead captured via Pabbly Webhook Integration` }]),
      platform: platform,
      is_duplicate: isDup ? 1 : 0
    };

    await dbRun(
      `INSERT INTO leads (
        id, firstName, lastName, fullName, email, phone, status, capturedAt, slaExpiresAt,
        slaAlertSent, contactedAt, responseTimeMs, customFields, assignedRep, attribution, tags, messages, notes, platform, is_duplicate
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        leadRecord.id, leadRecord.firstName, leadRecord.lastName, leadRecord.fullName, leadRecord.email,
        leadRecord.phone, leadRecord.status, leadRecord.capturedAt, leadRecord.slaExpiresAt, leadRecord.slaAlertSent,
        leadRecord.contactedAt, leadRecord.responseTimeMs, leadRecord.customFields, leadRecord.assignedRep,
        leadRecord.attribution, leadRecord.tags, leadRecord.messages, leadRecord.notes, leadRecord.platform, leadRecord.is_duplicate
      ]
    );

    // Dispatch notifications to the assigned representative
    await sendLeadNotifications(leadRecord, assignedRep);

    await logEvent('CRM_LEAD_CAPTURE', `Auto-created CRM record via API for lead ${leadRecord.fullName}. Assigned to ${assignedRep.name}.`, `Duplicate check: ${isDup ? '⚠️ Yes' : 'No'}`);
    res.status(200).json({ status: 'success', leadId: newLeadId });

  } catch (error) {
    await logEvent('CRM_ERROR', 'Failed to process direct API lead payload.', error.message);
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// Meta Webhook challenges verification (hub.challenge)
app.get('/webhooks/meta/leadgen', async (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  const config = await dbGet("SELECT verifyToken FROM meta_config WHERE id = 1");
  const serverVerifyToken = (config && config.verifyToken) || "DS_AUTOMATION_VERIFY_TOKEN_2026";

  if (mode === 'subscribe' && token === serverVerifyToken) {
    await logEvent('WEBHOOK_HANDSHAKE', 'Webhook verify challenge completed successfully.', `Challenge: ${challenge}`);
    res.status(200).send(challenge);
  } else {
    await logEvent('WEBHOOK_ERROR', 'Webhook challenge failed. Token mismatch.', `Received token: ${token}`);
    res.sendStatus(403);
  }
});

// Real-Time Webhook lead capture notification
app.post('/webhooks/meta/leadgen', async (req, res) => {
  try {
    const payload = req.body;
    await logEvent('WEBHOOK_RECEIVED', 'Real-time webhook notification received from Meta.', JSON.stringify(payload));

    const entry = payload.entry && payload.entry[0];
    const change = entry && entry.changes && entry.changes[0];
    if (!change || change.field !== 'leadgen') {
      return res.status(200).json({ status: 'ignored', message: 'Not a leadgen field notification' });
    }

    const val = change.value;
    const leadgenId = val.leadgen_id;
    const formId = val.form_id;
    const pageId = val.page_id;
    const adId = val.ad_id || 'ad_mock_99';
    const adsetId = val.adset_id || 'adset_mock_99';
    const campaignId = val.campaign_id || 'camp_mock_99';

    // Fetch mapped configuration and parse fields
    const form = await dbGet("SELECT * FROM forms WHERE id = ?", [formId]);
    const mappingRow = await dbGet("SELECT * FROM field_mappings WHERE formId = ?", [formId]);

    if (!form || !mappingRow) {
      await logEvent('CRM_WARNING', `No mapping configuration found for Meta Form ${formId}. Lead creation aborted.`);
      return res.status(200).json({ status: 'error', message: 'No mapping found' });
    }

    const fields = JSON.parse(form.fields);
    const mapping = JSON.parse(mappingRow.mappings);

    // Dynamic Lead Details fetching (real Meta Graph API or simulated mock data)
    let leadDetails = {
      firstName: '',
      lastName: '',
      fullName: '',
      email: '',
      phone: '',
      customFields: {}
    };

    // If payload already contains lead data (like the Simulator sends)
    if (val.fullName || val.email || val.phone) {
      leadDetails.firstName = val.firstName || '';
      leadDetails.lastName = val.lastName || '';
      leadDetails.fullName = val.fullName || `${val.firstName || ''} ${val.lastName || ''}`.trim();
      leadDetails.email = val.email || '';
      leadDetails.phone = val.phone || '';
      
      // Populate custom fields based on form's remaining questions
      if (formId === 'f_101') {
        leadDetails.customFields.buyTimeframe = val.buyTimeframe || 'Immediate';
      } else {
        leadDetails.customFields.fitnessGoal = val.fitnessGoal || 'Fat Loss & Strength';
      }
    } else {
      // Real Meta Webhook: Fetch lead fields using Graph API with Page Access Token
      const configRow = await dbGet("SELECT connectedPages FROM meta_config WHERE id = 1");
      let pageAccessToken = "";
      if (configRow && configRow.connectedPages) {
        const pages = JSON.parse(configRow.connectedPages || '[]');
        const page = pages.find(p => p.id === pageId);
        if (page && page.accessToken) {
          pageAccessToken = page.accessToken;
        }
      }

      if (!pageAccessToken) {
        await logEvent('CRM_WARNING', `No page access token found for Page ID ${pageId}. Using simulated default lead values.`);
        leadDetails.firstName = 'Jane';
        leadDetails.lastName = 'Miller';
        leadDetails.fullName = 'Jane Miller';
        leadDetails.email = 'jane.miller@fitness.org';
        leadDetails.phone = '(415) 555-2671';
        if (formId === 'f_101') {
          leadDetails.customFields.buyTimeframe = 'Immediate';
        } else {
          leadDetails.customFields.fitnessGoal = 'Fat Loss & Strength';
        }
      } else {
        try {
          await logEvent('WEBHOOK_API_CALL', `Requesting Graph API for lead ID: ${leadgenId}`);
          const graphUrl = `https://graph.facebook.com/v20.0/${leadgenId}?access_token=${pageAccessToken}`;
          const response = await fetch(graphUrl);
          if (!response.ok) {
            const errText = await response.text();
            throw new Error(`Graph API error: ${response.statusText} (${errText})`);
          }
          
          const data = await response.json();
          await logEvent('WEBHOOK_API_SUCCESS', `Fetched real lead data from Meta Graph API`, JSON.stringify(data));

          const fieldData = data.field_data || [];
          const formFields = {};
          fieldData.forEach(item => {
            if (item.name && item.values && item.values.length > 0) {
              formFields[item.name] = item.values[0];
            }
          });

          // Helper to map values from the Graph API response
          const getMappedVal = (crmFieldKey) => {
            const fieldId = mapping[crmFieldKey];
            return fieldId ? (formFields[fieldId] || '') : '';
          };

          leadDetails.fullName = getMappedVal('fullName');
          leadDetails.email = getMappedVal('email');
          leadDetails.phone = getMappedVal('phone');

          if (leadDetails.fullName) {
            const parts = leadDetails.fullName.split(' ');
            leadDetails.firstName = parts[0] || '';
            leadDetails.lastName = parts.slice(1).join(' ') || '';
          }

          // Custom Fields mapping
          if (mapping.custom) {
            Object.entries(mapping.custom).forEach(([customKey, fieldId]) => {
              leadDetails.customFields[customKey] = formFields[fieldId] || '';
            });
          }
        } catch (err) {
          await logEvent('CRM_ERROR', `Meta Graph API request failed. Falling back to default lead.`, err.message);
          leadDetails.firstName = 'Jane';
          leadDetails.lastName = 'Miller';
          leadDetails.fullName = 'Jane Miller';
          leadDetails.email = 'jane.miller@fitness.org';
          leadDetails.phone = '(415) 555-2671';
        }
      }
    }

    // Check duplicate
    const isDup = await checkDuplicateLead(leadDetails.email, leadDetails.phone);

    // Round Robin rep assignment
    const assignedRep = await assignRepRoundRobin();

    // Create CRM Lead
    const newLeadId = 'lead_' + Math.random().toString(36).substr(2, 9);
    const capturedTime = new Date().toISOString();
    
    // SLA set to 2 hours
    const slaExpires = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

    const leadRecord = {
      id: newLeadId,
      firstName: leadDetails.firstName,
      lastName: leadDetails.lastName,
      fullName: leadDetails.fullName,
      email: leadDetails.email,
      phone: leadDetails.phone,
      status: 'New',
      capturedAt: capturedTime,
      slaExpiresAt: slaExpires,
      slaAlertSent: 0,
      contactedAt: null,
      responseTimeMs: null,
      customFields: JSON.stringify(leadDetails.customFields),
      assignedRep: JSON.stringify(assignedRep),
      attribution: JSON.stringify([{ campaignId, adsetId, adId, formId }]),
      tags: JSON.stringify([form.platform === 'Facebook' ? 'Meta FB Lead' : 'Meta IG Lead']),
      messages: JSON.stringify([]),
      notes: JSON.stringify([{ timestamp: capturedTime, text: `Lead captured via Meta Webhook for Form: ${form.name}` }]),
      platform: form.platform,
      is_duplicate: isDup ? 1 : 0
    };

    await dbRun(
      `INSERT INTO leads (
        id, firstName, lastName, fullName, email, phone, status, capturedAt, slaExpiresAt,
        slaAlertSent, contactedAt, responseTimeMs, customFields, assignedRep, attribution, tags, messages, notes, platform, is_duplicate
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        leadRecord.id, leadRecord.firstName, leadRecord.lastName, leadRecord.fullName, leadRecord.email,
        leadRecord.phone, leadRecord.status, leadRecord.capturedAt, leadRecord.slaExpiresAt, leadRecord.slaAlertSent,
        leadRecord.contactedAt, leadRecord.responseTimeMs, leadRecord.customFields, leadRecord.assignedRep,
        leadRecord.attribution, leadRecord.tags, leadRecord.messages, leadRecord.notes, leadRecord.platform, leadRecord.is_duplicate
      ]
    );

    // Dispatch notifications to the assigned representative
    await sendLeadNotifications(leadRecord, assignedRep);

    await logEvent('CRM_LEAD_CAPTURE', `Auto-created CRM record for lead ${leadRecord.fullName}. Assigned to ${assignedRep.name}.`, `Duplicate check: ${isDup ? '⚠️ Yes' : 'No'}`);
    res.status(200).json({ status: 'success', leadId: newLeadId });

  } catch (error) {
    await logEvent('CRM_ERROR', 'Failed to process lead webhook payload.', error.message);
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// Fetch system logs
app.get('/api/logs', async (req, res) => {
  const rows = await dbAll("SELECT * FROM system_logs ORDER BY timestamp DESC LIMIT 50");
  res.json(rows);
});

// Fetch system status & rate limits
app.get('/api/status', async (req, res) => {
  // Mock live metrics & Meta limits
  res.json({
    status: 'online',
    rateLimits: {
      limit: 200,
      used: 48,
      percent: 24,
      callsCount: 96
    }
  });
});

// Fetch connected Pages / Meta credentials
app.get('/api/config', async (req, res) => {
  const config = await dbGet("SELECT * FROM meta_config WHERE id = 1");
  if (config) {
    res.json({
      appId: config.appId,
      appSecret: config.appSecret,
      verifyToken: config.verifyToken,
      connectedPages: JSON.parse(config.connectedPages || '[]')
    });
  } else {
    res.json({ appId: '', appSecret: '', verifyToken: '', connectedPages: [] });
  }
});

// Save Meta credentials config
app.post('/api/config', async (req, res) => {
  const { appId, appSecret, verifyToken } = req.body;
  const existing = await dbGet("SELECT id FROM meta_config WHERE id = 1");
  if (existing) {
    await dbRun("UPDATE meta_config SET appId = ?, appSecret = ?, verifyToken = ? WHERE id = 1", [appId, appSecret, verifyToken]);
  } else {
    await dbRun(
      "INSERT INTO meta_config (id, appId, appSecret, verifyToken, connectedPages) VALUES (?, ?, ?, ?, ?)",
      [1, appId, appSecret, verifyToken, JSON.stringify([])]
    );
  }
  await logEvent('SYSTEM', 'Meta OAuth connection secrets updated.');
  res.json({ status: 'success', message: 'Credentials updated successfully' });
});

// Save Page linking configuration
app.post('/api/config/pages', async (req, res) => {
  const { pages } = req.body;
  await dbRun("UPDATE meta_config SET connectedPages = ? WHERE id = 1", [JSON.stringify(pages)]);
  await logEvent('SYSTEM', `Linked ${pages.length} Facebook/Instagram Pages to CRM.`);
  res.json({ status: 'success', message: 'Pages updated' });
});

// Fetch forms
app.get('/api/forms', async (req, res) => {
  const rows = await dbAll("SELECT * FROM forms");
  const parsed = rows.map(r => ({ ...r, fields: JSON.parse(r.fields) }));
  res.json(parsed);
});

// Add custom lead form
app.post('/api/forms', async (req, res) => {
  const { id, name, platform, fields } = req.body;
  await dbRun("INSERT OR REPLACE INTO forms (id, name, platform, fields) VALUES (?, ?, ?, ?)", [id, name, platform, JSON.stringify(fields)]);
  await logEvent('SYSTEM', `Registered new Lead Form template: ${name} (${platform})`);
  res.json({ status: 'success' });
});

// Fetch field mappings
app.get('/api/mappings', async (req, res) => {
  const rows = await dbAll("SELECT * FROM field_mappings");
  const parsed = {};
  rows.forEach(r => {
    parsed[r.formId] = JSON.parse(r.mappings);
  });
  res.json(parsed);
});

// Save mapping
app.post('/api/mappings', async (req, res) => {
  const { formId, mappings } = req.body;
  await dbRun("INSERT OR REPLACE INTO field_mappings (formId, mappings) VALUES (?, ?)", [formId, JSON.stringify(mappings)]);
  await logEvent('SYSTEM', `Saved form fields mapping template for Form: ${formId}`);
  res.json({ status: 'success' });
});

// Fetch CRM Leads
app.get('/api/leads', async (req, res) => {
  const rows = await dbAll("SELECT * FROM leads ORDER BY capturedAt DESC");
  const parsed = rows.map(r => ({
    ...r,
    customFields: JSON.parse(r.customFields || '{}'),
    assignedRep: JSON.parse(r.assignedRep || '{}'),
    attribution: JSON.parse(r.attribution || '[]'),
    tags: JSON.parse(r.tags || '[]'),
    messages: JSON.parse(r.messages || '[]'),
    notes: JSON.parse(r.notes || '[]')
  }));
  res.json(parsed);
});

// Update Lead Details (Name, Email, Phone, Status)
app.post('/api/leads/:id/update', async (req, res) => {
  const leadId = req.params.id;
  const { fullName, email, phone, status } = req.body;

  const lead = await dbGet("SELECT * FROM leads WHERE id = ?", [leadId]);
  if (!lead) {
    return res.status(404).json({ status: 'error', message: 'Lead not found' });
  }

  const oldName = lead.fullName;
  const oldEmail = lead.email;
  const oldPhone = lead.phone;
  const oldStatus = lead.status;

  const isDup = await checkDuplicateLead(email, phone);

  let contactedAtTime = lead.contactedAt;
  let respMs = lead.responseTimeMs;
  if (status && status !== 'New' && oldStatus === 'New') {
    contactedAtTime = new Date().toISOString();
    respMs = new Date(contactedAtTime) - new Date(lead.capturedAt);
  }

  let notesList = JSON.parse(lead.notes || '[]');
  const changedFields = [];
  if (fullName && fullName !== oldName) changedFields.push(`Name from "${oldName}" to "${fullName}"`);
  if (email && email !== oldEmail) changedFields.push(`Email from "${oldEmail || '-'}" to "${email || '-'}"`);
  if (phone && phone !== oldPhone) changedFields.push(`Phone from "${oldPhone || '-'}" to "${phone || '-'}"`);
  if (status && status !== oldStatus) changedFields.push(`Status from "${oldStatus}" to "${status}"`);

  if (changedFields.length > 0) {
    notesList.push({
      timestamp: new Date().toISOString(),
      text: `Fields edited: ${changedFields.join(', ')}`
    });
    await logEvent('CRM_ACTION', `Updated fields for lead ${fullName || oldName}: ${changedFields.join(', ')}`);
  }

  await dbRun(
    `UPDATE leads SET fullName = ?, email = ?, phone = ?, status = ?, contactedAt = ?, responseTimeMs = ?, notes = ?, is_duplicate = ? WHERE id = ?`,
    [
      fullName || oldName,
      email !== undefined ? email : oldEmail,
      phone !== undefined ? phone : oldPhone,
      status || oldStatus,
      contactedAtTime,
      respMs,
      JSON.stringify(notesList),
      isDup ? 1 : 0,
      leadId
    ]
  );

  res.json({ status: 'success', message: 'Lead updated successfully' });
});

// Update Lead Status only
app.post('/api/leads/:id/status', async (req, res) => {
  const leadId = req.params.id;
  const { status } = req.body;
  const lead = await dbGet("SELECT * FROM leads WHERE id = ?", [leadId]);

  if (lead) {
    let contactedTime = lead.contactedAt;
    let respMs = lead.responseTimeMs;
    if (status !== 'New' && lead.status === 'New') {
      contactedTime = new Date().toISOString();
      respMs = new Date(contactedTime) - new Date(lead.capturedAt);
    }

    let notesList = JSON.parse(lead.notes || '[]');
    notesList.push({ timestamp: new Date().toISOString(), text: `CRM Status set to: ${status}` });

    await dbRun(
      "UPDATE leads SET status = ?, contactedAt = ?, responseTimeMs = ?, notes = ? WHERE id = ?",
      [status, contactedTime, respMs, JSON.stringify(notesList), leadId]
    );

    await logEvent('CRM_ACTION', `Lead status updated to ${status} for ${lead.fullName}`);
    res.json({ status: 'success' });
  } else {
    res.status(404).json({ status: 'error' });
  }
});

// CRM Two-Way Inbox: Send message
app.post('/api/leads/:id/messages/send', async (req, res) => {
  const leadId = req.params.id;
  const { text } = req.body;

  const lead = await dbGet("SELECT * FROM leads WHERE id = ?", [leadId]);
  if (lead) {
    let msgList = JSON.parse(lead.messages || '[]');
    msgList.push({ direction: 'outgoing', timestamp: new Date().toISOString(), text });

    let statusVal = lead.status;
    let contactedTime = lead.contactedAt;
    let respMs = lead.responseTimeMs;

    if (lead.status === 'New') {
      statusVal = 'Contacted';
      contactedTime = new Date().toISOString();
      respMs = new Date(contactedTime) - new Date(lead.capturedAt);
    }

    await dbRun(
      "UPDATE leads SET messages = ?, status = ?, contactedAt = ?, responseTimeMs = ? WHERE id = ?",
      [JSON.stringify(msgList), statusVal, contactedTime, respMs, leadId]
    );

    await logEvent('DM_SENT', `Sent outgoing DM/reply to ${lead.fullName}.`, `Message: "${text}"`);
    res.json({ status: 'success' });
  } else {
    res.status(404).json({ status: 'error' });
  }
});

// CRM Two-Way Inbox: Mock receive message
app.post('/api/leads/:id/messages/receive', async (req, res) => {
  const leadId = req.params.id;
  const { text } = req.body;

  const lead = await dbGet("SELECT * FROM leads WHERE id = ?", [leadId]);
  if (lead) {
    let msgList = JSON.parse(lead.messages || '[]');
    msgList.push({ direction: 'incoming', timestamp: new Date().toISOString(), text });

    await dbRun("UPDATE leads SET messages = ? WHERE id = ?", [JSON.stringify(msgList), leadId]);
    await logEvent('DM_RECEIVED', `Received incoming DM from ${lead.fullName}.`, `Message: "${text}"`);
    res.json({ status: 'success' });
  } else {
    res.status(404).json({ status: 'error' });
  }
});

// Schedule message
app.post('/api/messages/schedule', async (req, res) => {
  const { leadId, text, delaySeconds } = req.body;
  const id = 'sched_' + Math.random().toString(36).substr(2, 9);
  const sendAt = new Date(Date.now() + delaySeconds * 1000).toISOString();

  await dbRun(
    "INSERT INTO scheduled_messages (id, leadId, text, sendAt, sent) VALUES (?, ?, ?, ?, 0)",
    [id, leadId, text, sendAt]
  );
  await logEvent('CRM_ACTION', `Message scheduled to lead ${leadId} in ${delaySeconds} seconds.`);
  res.json({ status: 'success' });
});

// Fetch scheduled messages
app.get('/api/messages/scheduled', async (req, res) => {
  const rows = await dbAll("SELECT * FROM scheduled_messages WHERE sent = 0");
  res.json(rows);
});

// Seed demo leads for testing
app.post('/api/leads/seed', async (req, res) => {
  // Clear existing leads first to avoid constraints
  await dbRun("DELETE FROM leads");
  await dbRun("UPDATE sales_reps SET activeLeads = 0");

  const now = new Date();
  const demoLeads = [
    {
      id: 'demo_1',
      firstName: 'John',
      lastName: 'Doe',
      fullName: 'John Doe',
      email: 'john.doe@gmail.com',
      phone: '+919988776655',
      status: 'New',
      capturedAt: new Date(now.getTime() - 25 * 60 * 1000).toISOString(), // 25 mins ago
      slaExpiresAt: new Date(now.getTime() + 1.5 * 60 * 60 * 1000).toISOString(),
      customFields: JSON.stringify({ fitnessGoal: 'Gain Muscle' }),
      assignedRep: JSON.stringify({ id: 'rep_1', name: 'Sarah Connor', email: 'sarah@skynet-leads.com' }),
      attribution: JSON.stringify([{ campaignId: 'camp_101', adsetId: 'adset_101', adId: 'ad_101', formId: 'f_102' }]),
      tags: JSON.stringify(['Meta IG Lead']),
      messages: JSON.stringify([
        { direction: 'incoming', timestamp: new Date(now.getTime() - 25 * 60 * 1000).toISOString(), text: 'Hi, I saw your Shred program.' }
      ]),
      notes: JSON.stringify([{ timestamp: now.toISOString(), text: 'Demo lead seeded.' }]),
      platform: 'Instagram',
      is_duplicate: 0
    },
    {
      id: 'demo_2',
      firstName: 'Jane',
      lastName: 'Smith',
      fullName: 'Jane Smith',
      email: 'jane.smith@yahoo.com',
      phone: '+14155559876',
      status: 'Contacted',
      capturedAt: new Date(now.getTime() - 3 * 60 * 60 * 1000).toISOString(), // 3 hours ago
      slaExpiresAt: new Date(now.getTime() - 1 * 60 * 60 * 1000).toISOString(), // Breached
      customFields: JSON.stringify({ buyTimeframe: 'Immediate' }),
      assignedRep: JSON.stringify({ id: 'rep_2', name: 'John Connor', email: 'john@skynet-leads.com' }),
      attribution: JSON.stringify([{ campaignId: 'camp_202', adsetId: 'adset_202', adId: 'ad_202', formId: 'f_101' }]),
      tags: JSON.stringify(['Meta FB Lead']),
      messages: JSON.stringify([
        { direction: 'incoming', timestamp: new Date(now.getTime() - 3 * 60 * 60 * 1000).toISOString(), text: 'Interested in VIP condos.' },
        { direction: 'outgoing', timestamp: new Date(now.getTime() - 2.5 * 60 * 60 * 1000).toISOString(), text: 'Great, what price range?' }
      ]),
      notes: JSON.stringify([{ timestamp: now.toISOString(), text: 'Demo lead seeded.' }]),
      platform: 'Facebook',
      is_duplicate: 0
    }
  ];

  for (const lead of demoLeads) {
    await dbRun(
      `INSERT INTO leads (
        id, firstName, lastName, fullName, email, phone, status, capturedAt, slaExpiresAt,
        slaAlertSent, contactedAt, responseTimeMs, customFields, assignedRep, attribution, tags, messages, notes, platform, is_duplicate
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        lead.id, lead.firstName, lead.lastName, lead.fullName, lead.email, lead.phone, lead.status,
        lead.capturedAt, lead.slaExpiresAt, 0, null, null, lead.customFields, lead.assignedRep,
        lead.attribution, lead.tags, lead.messages, lead.notes, lead.platform, lead.is_duplicate
      ]
    );
  }

  await dbRun("UPDATE sales_reps SET activeLeads = 1 WHERE id = 'rep_1'");
  await dbRun("UPDATE sales_reps SET activeLeads = 1 WHERE id = 'rep_2'");

  await logEvent('SYSTEM', 'Seeded CRM database with demonstration leads.');
  res.json({ status: 'success' });
});

// Clear simulation DB
app.post('/api/leads/clear', async (req, res) => {
  await dbRun("DELETE FROM leads");
  await dbRun("DELETE FROM system_logs");
  await dbRun("DELETE FROM scheduled_messages");
  await dbRun("UPDATE sales_reps SET activeLeads = 0");
  await logEvent('SYSTEM', 'Simulation database reset.');
  res.json({ status: 'success' });
});

// Fetch active sales reps
app.get('/api/reps', async (req, res) => {
  const rows = await dbAll("SELECT * FROM sales_reps");
  res.json(rows);
});

// Add new sales rep
app.post('/api/reps', async (req, res) => {
  const { name, email } = req.body;
  const id = 'rep_' + Math.random().toString(36).substr(2, 9);
  await dbRun("INSERT INTO sales_reps (id, name, email, activeLeads) VALUES (?, ?, ?, 0)", [id, name, email]);
  await logEvent('SYSTEM', `Registered new sales representative: ${name} (${email})`);
  res.json({ status: 'success' });
});

// Fetch aggregate analytics
app.get('/api/analytics', async (req, res) => {
  try {
    const leads = await dbAll("SELECT * FROM leads");
    const reps = await dbAll("SELECT * FROM sales_reps");

    const totalLeads = leads.length;
    const fbLeads = leads.filter(l => l.platform === 'Facebook').length;
    const igLeads = leads.filter(l => l.platform === 'Instagram').length;

    // Status distributions
    const newLeads = leads.filter(l => l.status === 'New').length;
    const contactedLeads = leads.filter(l => l.status === 'Contacted').length;
    const qualifiedLeads = leads.filter(l => l.status === 'Qualified').length;
    const lostLeads = leads.filter(l => l.status === 'Lost').length;

    // Response times
    const responded = leads.filter(l => l.responseTimeMs !== null);
    const avgResponseTimeMs = responded.length > 0
      ? responded.reduce((acc, curr) => acc + curr.responseTimeMs, 0) / responded.length
      : 0;

    // Conversions
    const conversionRate = totalLeads > 0 ? ((qualifiedLeads / totalLeads) * 100).toFixed(1) : 0;

    res.json({
      totalLeads,
      sourceBreakdown: { facebook: fbLeads, instagram: igLeads },
      statusCounts: { New: newLeads, Contacted: contactedLeads, Qualified: qualifiedLeads, Lost: lostLeads },
      avgResponseTimeMs,
      conversionRate,
      repsPerformance: reps.map(r => ({ name: r.name, activeLeads: r.activeLeads }))
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// BACKGROUND LOOPS & ALERTS
// ==========================================

// Check SLA timer violations every 10 seconds
setInterval(async () => {
  try {
    const now = new Date().toISOString();
    const breached = await dbAll("SELECT * FROM leads WHERE status = 'New' AND slaExpiresAt <= ? AND slaAlertSent = 0", [now]);
    for (const lead of breached) {
      await dbRun("UPDATE leads SET slaAlertSent = 1 WHERE id = ?", [lead.id]);
      const rep = JSON.parse(lead.assignedRep || '{}');
      await logEvent('SLA_BREACH', `⚠️ SLA Alert: New lead ${lead.fullName} has been uncontacted for > 2 hours! Warning sent to ${rep.name || 'Unassigned'}.`);
    }
  } catch (err) {
    console.error('SLA background loop error:', err.message);
  }
}, 10000);

// Scheduled messages sender worker loop (runs every 3 seconds)
setInterval(async () => {
  try {
    const now = new Date().toISOString();
    const pending = await dbAll("SELECT * FROM scheduled_messages WHERE sent = 0 AND sendAt <= ?", [now]);
    for (const msg of pending) {
      const lead = await dbGet("SELECT * FROM leads WHERE id = ?", [msg.leadId]);
      if (lead) {
        let msgList = JSON.parse(lead.messages || '[]');
        msgList.push({ direction: 'outgoing', timestamp: new Date().toISOString(), text: msg.text });
        
        await dbRun("UPDATE leads SET messages = ? WHERE id = ?", [JSON.stringify(msgList), msg.leadId]);
        await dbRun("UPDATE scheduled_messages SET sent = 1 WHERE id = ?", [msg.id]);
        await logEvent('AUTO_DM_SENT', `⏱️ Scheduled message sent to ${lead.fullName}: "${msg.text}"`);
      }
    }
  } catch (err) {
    console.error('Scheduler worker loop error:', err.message);
  }
}, 3000);

// Start server
app.listen(PORT, () => {
  console.log(`Instagram Lead Capture Server is running at http://localhost:${PORT}`);
});
