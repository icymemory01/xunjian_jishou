'use strict';

const { nowISO } = require('../context');

/** 用户加入某企业后，取消其其他待处理邀请与加入申请，避免多个企业同时占用身份。 */
function cancelUserPendingInvitesAndJoins(db, userId, exceptEnterpriseId = null) {
  const now = nowISO();
  if (exceptEnterpriseId) {
    db.run("UPDATE invitations SET status = 'cancelled', responded_at = ? WHERE target_user_id = ? AND status = 'pending' AND enterprise_id != ?", now, userId, exceptEnterpriseId);
  } else {
    db.run("UPDATE invitations SET status = 'cancelled', responded_at = ? WHERE target_user_id = ? AND status = 'pending'", now, userId);
  }
  db.run("UPDATE join_requests SET status = 'cancelled', reviewed_at = ? WHERE user_id = ? AND status = 'pending'", now, userId);
}

/** 待审核或已驳回企业的创建人取消注册：清掉成员关系与企业占位记录，恢复个人身份。 */
function deletePendingEnterprise(db, enterpriseId) {
  db.run('DELETE FROM invitations WHERE enterprise_id = ?', enterpriseId);
  db.run('DELETE FROM join_requests WHERE enterprise_id = ?', enterpriseId);
  db.run('DELETE FROM exit_requests WHERE enterprise_id = ?', enterpriseId);
  db.run('DELETE FROM enterprise_members WHERE enterprise_id = ?', enterpriseId);
  db.run('DELETE FROM enterprises WHERE id = ?', enterpriseId);
}

function getEnterpriseMembership(db, userId) {
  return db.get(`
    SELECT em.*, e.name AS enterprise_name, e.status AS enterprise_status, e.primary_user_id, e.created_by AS enterprise_created_by
    FROM enterprise_members em JOIN enterprises e ON e.id = em.enterprise_id
    WHERE em.user_id = ?
  `, userId);
}

module.exports = { cancelUserPendingInvitesAndJoins, deletePendingEnterprise, getEnterpriseMembership };
