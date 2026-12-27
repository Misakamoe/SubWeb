/**
 * 验证表单必填项
 * @param {Object} form - 表单数据
 * @returns {boolean} 验证结果
 */
export const validateForm = (form) => {
  return typeof form.sourceSubUrl === 'string' && form.sourceSubUrl.trim() !== '' &&
    typeof form.clientType === 'string' && form.clientType.trim() !== ''
}
