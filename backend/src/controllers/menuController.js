const menu = require('../services/menuService');

async function getFullMenu(req, res) {
  return res.json(await menu.getFullMenu());
}

async function getMenuItemById(req, res) {
  return res.json(await menu.getMenuItemById(req.params.id));
}

async function createMenuItem(req, res) {
  const item = await menu.createMenuItem(req.body ?? {});
  return res.status(201).json(item);
}

async function updateMenuItem(req, res) {
  return res.json(await menu.updateMenuItem(req.params.id, req.body ?? {}));
}

async function deleteMenuItem(req, res) {
  const result = await menu.deleteMenuItem(req.params.id);
  return result ? res.json(result) : res.status(204).end();
}

module.exports = { getFullMenu, getMenuItemById, createMenuItem, updateMenuItem, deleteMenuItem };
