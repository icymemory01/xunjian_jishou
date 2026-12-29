'use strict';

const { HttpError } = require('../http');
const { isActiveEnterpriseMember } = require('../context');

/** 文件是否由本人上传，或由同一已生效企业的其他负责人上传。 */
function canUseFile(db, file, userId, enterpriseId) {
  if (!file) return false;
  if (file.owner_user_id === userId) return true;
  if (enterpriseId && isActiveEnterpriseMember(db, file.owner_user_id, enterpriseId)) return true;
  return false;
}

function validateImageIds(db, ids, userId, enterpriseId) {
  if (!ids.length) return;
  for (const id of ids) {
    const file = db.get('SELECT * FROM files WHERE id = ?', id);
    if (!file || file.kind !== 'image' || !canUseFile(db, file, userId, enterpriseId)) {
      throw new HttpError(400, '图片附件不存在或无权使用');
    }
  }
}

function validateBidFile(db, fileId, userId, enterpriseId) {
  if (!fileId) return null;
  const file = db.get('SELECT * FROM files WHERE id = ?', fileId);
  if (!file || file.kind !== 'bid' || !canUseFile(db, file, userId, enterpriseId)) {
    throw new HttpError(400, '标书文件不存在或无权使用，请重新上传');
  }
  return file;
}

function publicFile(file) {
  return {
    id: file.id,
    name: file.original_name,
    mime: file.mime,
    size: file.size,
    kind: file.kind,
    url: `/uploads/${file.id}`,
    created_at: file.created_at
  };
}

module.exports = { canUseFile, validateImageIds, validateBidFile, publicFile };
