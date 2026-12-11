const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const controller = require('../controllers/ledger.controller');

const router = express.Router();

router.use(authenticateJwt);

router.get('/summary', controller.getSummary);

// Cash, Bank & UPI Accounts
router.get('/accounts', controller.listAccounts);
router.post('/accounts', controller.createAccount);
router.put('/accounts/:id', controller.updateAccount);

// Common Payment Entry, Split Payments & Contra Transfers
router.get('/customers/:id/udhar-summary', controller.getCustomerUdharSummary);
router.post('/udhar-recovery', controller.recordUdharRecovery);
router.get('/pending-bills', controller.listPendingBills);
router.get('/payments', controller.listPayments);
router.post('/payments', controller.recordPayment);

// Party Ledger Statements, Cash Book & Day Book
router.get('/party-statement', controller.getPartyStatement);
router.get('/cash-book', controller.getCashBook);
router.get('/day-book', controller.getDayBook);

// Expense Categories & Daily / Recurring Expenses
router.get('/expense-categories', controller.listExpenseCategories);
router.post('/expense-categories', controller.createExpenseCategory);
router.get('/expenses/recurring-due', controller.getRecurringDueExpenses);
router.get('/expenses', controller.listExpenses);
router.post('/expenses', controller.createExpense);
router.delete('/expenses/:id', controller.deleteExpense);

module.exports = router;
