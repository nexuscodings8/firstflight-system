-- Database rules (PostgreSQL triggers rewritten for MariaDB). A refusal raises SQLSTATE 45000 with the same
-- message as before. Each rule that compares "every column" lists the columns explicitly: when a column is added
-- to journal_entries or payment_submissions, add it here too.
CREATE SEQUENCE IF NOT EXISTS employee_number_seq START WITH 1 INCREMENT BY 1;--> statement-breakpoint
-- Staff and admin accounts get the next employee number (FF-EMP-0001…); it never changes afterwards.
CREATE TRIGGER users_employee_number_ins BEFORE INSERT ON users FOR EACH ROW
BEGIN
  IF NEW.role <> 'CLIENT' AND NEW.employee_number IS NULL THEN
    SET NEW.employee_number = CONCAT('FF-EMP-', LPAD(NEXT VALUE FOR employee_number_seq, 4, '0'));
  END IF;
END;--> statement-breakpoint
CREATE TRIGGER users_employee_number_upd BEFORE UPDATE ON users FOR EACH ROW
BEGIN
  IF OLD.employee_number IS NOT NULL AND NOT (NEW.employee_number <=> OLD.employee_number) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Employee numbers never change';
  END IF;
  IF NEW.role <> 'CLIENT' AND NEW.employee_number IS NULL THEN
    SET NEW.employee_number = CONCAT('FF-EMP-', LPAD(NEXT VALUE FOR employee_number_seq, 4, '0'));
  END IF;
END;--> statement-breakpoint
-- Employee cards: one per staff account, created with it.
CREATE TRIGGER users_employee_card_ins AFTER INSERT ON users FOR EACH ROW
BEGIN
  IF NEW.employee_number IS NOT NULL THEN
    INSERT IGNORE INTO employee_cards (id, user_id, issued_at) VALUES (UUID(), NEW.id, NOW(3));
  END IF;
END;--> statement-breakpoint
CREATE TRIGGER users_employee_card_upd AFTER UPDATE ON users FOR EACH ROW
BEGIN
  IF NEW.employee_number IS NOT NULL AND NOT (NEW.employee_number <=> OLD.employee_number) THEN
    INSERT IGNORE INTO employee_cards (id, user_id, issued_at) VALUES (UUID(), NEW.id, NOW(3));
  END IF;
END;--> statement-breakpoint
-- Posted journal records are never changed or deleted (a reversal sets reversed_by_id once, nothing else).
CREATE TRIGGER journal_entries_no_update BEFORE UPDATE ON journal_entries FOR EACH ROW
BEGIN
  IF OLD.reversed_by_id IS NOT NULL OR NOT (NEW.`id` <=> OLD.`id`) OR NOT (NEW.`number` <=> OLD.`number`) OR NOT (NEW.`entry_date` <=> OLD.`entry_date`) OR NOT (NEW.`description` <=> OLD.`description`) OR NOT (NEW.`currency` <=> OLD.`currency`) OR NOT (NEW.`source_type` <=> OLD.`source_type`) OR NOT (NEW.`source_id` <=> OLD.`source_id`) OR NOT (NEW.`source_ref` <=> OLD.`source_ref`) OR NOT (NEW.`application_id` <=> OLD.`application_id`) OR NOT (NEW.`client_id` <=> OLD.`client_id`) OR NOT (NEW.`invoice_id` <=> OLD.`invoice_id`) OR NOT (NEW.`recorded_by_id` <=> OLD.`recorded_by_id`) OR NOT (NEW.`process` <=> OLD.`process`) OR NOT (NEW.`reverses_id` <=> OLD.`reverses_id`) OR NOT (NEW.`original_amount` <=> OLD.`original_amount`) OR NOT (NEW.`original_currency` <=> OLD.`original_currency`) OR NOT (NEW.`exchange_rate` <=> OLD.`exchange_rate`) OR NOT (NEW.`created_at` <=> OLD.`created_at`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Posted journal records cannot be changed; record a reversal or an adjustment';
  END IF;
END;--> statement-breakpoint
CREATE TRIGGER journal_entries_no_delete BEFORE DELETE ON journal_entries FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Posted journal records cannot be changed or deleted; record a reversal or an adjustment';--> statement-breakpoint
CREATE TRIGGER journal_lines_no_update BEFORE UPDATE ON journal_lines FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Posted journal records cannot be changed or deleted; record a reversal or an adjustment';--> statement-breakpoint
CREATE TRIGGER journal_lines_no_delete BEFORE DELETE ON journal_lines FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Posted journal records cannot be changed or deleted; record a reversal or an adjustment';--> statement-breakpoint
-- Each journal line is a debit or a credit, never negative. (Balance of every entry is checked by the
-- application before posting, src/lib/accounting/post.ts: MariaDB can't defer a check to commit time.)
ALTER TABLE journal_lines ADD CONSTRAINT journal_lines_amounts CHECK (debit >= 0 AND credit >= 0 AND (debit = 0) <> (credit = 0));--> statement-breakpoint
-- Exchange rates are history: never edited or deleted.
CREATE TRIGGER exchange_rates_no_update BEFORE UPDATE ON exchange_rates FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Exchange rates are kept as history: add a new rate with its effective date instead';--> statement-breakpoint
CREATE TRIGGER exchange_rates_no_delete BEFORE DELETE ON exchange_rates FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Exchange rates are kept as history: add a new rate with its effective date instead';--> statement-breakpoint
-- A confirmed payment's amounts and rate snapshot never change (they can be filled in once if missing).
CREATE TRIGGER payments_fx_no_change BEFORE UPDATE ON payments FOR EACH ROW
BEGIN
  IF NOT (NEW.amount <=> OLD.amount) OR NOT (NEW.invoice_id <=> OLD.invoice_id)
     OR (OLD.original_amount IS NOT NULL AND NOT (NEW.original_amount <=> OLD.original_amount))
     OR (OLD.original_currency IS NOT NULL AND NOT (NEW.original_currency <=> OLD.original_currency))
     OR (OLD.exchange_rate IS NOT NULL AND NOT (NEW.exchange_rate <=> OLD.exchange_rate))
     OR (OLD.rwf_amount IS NOT NULL AND NOT (NEW.rwf_amount <=> OLD.rwf_amount)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A confirmed payment keeps its original amount, currency, rate and RWF value; record a correction instead';
  END IF;
END;--> statement-breakpoint
CREATE TRIGGER payments_keep BEFORE DELETE ON payments FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'An approved payment cannot be deleted; record a reversal or an adjustment instead';--> statement-breakpoint
-- An approved payment submission is final (its history log may still grow).
CREATE TRIGGER payment_submissions_approved_upd BEFORE UPDATE ON payment_submissions FOR EACH ROW
BEGIN
  IF OLD.status = 'APPROVED' AND (NOT (NEW.`id` <=> OLD.`id`) OR NOT (NEW.`invoice_id` <=> OLD.`invoice_id`) OR NOT (NEW.`application_id` <=> OLD.`application_id`) OR NOT (NEW.`submitted_by_id` <=> OLD.`submitted_by_id`) OR NOT (NEW.`amount` <=> OLD.`amount`) OR NOT (NEW.`method` <=> OLD.`method`) OR NOT (NEW.`reference` <=> OLD.`reference`) OR NOT (NEW.`paid_at` <=> OLD.`paid_at`) OR NOT (NEW.`proof_key` <=> OLD.`proof_key`) OR NOT (NEW.`proof_name` <=> OLD.`proof_name`) OR NOT (NEW.`proof_mime` <=> OLD.`proof_mime`) OR NOT (NEW.`loan_funded` <=> OLD.`loan_funded`) OR NOT (NEW.`loan_provider` <=> OLD.`loan_provider`) OR NOT (NEW.`loan_doc_key` <=> OLD.`loan_doc_key`) OR NOT (NEW.`loan_doc_name` <=> OLD.`loan_doc_name`) OR NOT (NEW.`status` <=> OLD.`status`) OR NOT (NEW.`client_note` <=> OLD.`client_note`) OR NOT (NEW.`internal_note` <=> OLD.`internal_note`) OR NOT (NEW.`rejection_reason` <=> OLD.`rejection_reason`) OR NOT (NEW.`reviewed_by_id` <=> OLD.`reviewed_by_id`) OR NOT (NEW.`reviewed_at` <=> OLD.`reviewed_at`) OR NOT (NEW.`payment_id` <=> OLD.`payment_id`) OR NOT (NEW.`original_amount` <=> OLD.`original_amount`) OR NOT (NEW.`original_currency` <=> OLD.`original_currency`) OR NOT (NEW.`exchange_rate` <=> OLD.`exchange_rate`) OR NOT (NEW.`rate_id` <=> OLD.`rate_id`) OR NOT (NEW.`rwf_amount` <=> OLD.`rwf_amount`) OR NOT (NEW.`invoice_rate` <=> OLD.`invoice_rate`) OR NOT (NEW.`invoice_rate_id` <=> OLD.`invoice_rate_id`) OR NOT (NEW.`rate_locked_at` <=> OLD.`rate_locked_at`) OR NOT (NEW.`source` <=> OLD.`source`) OR NOT (NEW.`submission_ref` <=> OLD.`submission_ref`) OR NOT (NEW.`instalment_index` <=> OLD.`instalment_index`) OR NOT (NEW.`consultant_note` <=> OLD.`consultant_note`) OR NOT (NEW.`correction_note` <=> OLD.`correction_note`) OR NOT (NEW.`rate_note` <=> OLD.`rate_note`) OR NOT (NEW.`created_at` <=> OLD.`created_at`)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'An approved payment submission cannot be changed; record a reversal or an adjustment instead';
  END IF;
END;--> statement-breakpoint
CREATE TRIGGER payment_submissions_approved_del BEFORE DELETE ON payment_submissions FOR EACH ROW
BEGIN
  IF OLD.status = 'APPROVED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'An approved payment submission cannot be deleted';
  END IF;
END;--> statement-breakpoint
-- Chart of accounts and currencies (as created by the PostgreSQL migrations 0008 and 0009).
INSERT IGNORE INTO ledger_accounts (id, code, name, type, contra, cash) VALUES
 (UUID(), '1000', 'Cash on hand', 'ASSET', false, true),
 (UUID(), '1010', 'Bank account', 'ASSET', false, true),
 (UUID(), '1020', 'Mobile money', 'ASSET', false, true),
 (UUID(), '1030', 'Card payments receivable', 'ASSET', false, true),
 (UUID(), '1150', 'Receivable from loan partners', 'ASSET', false, false),
 (UUID(), '1500', 'Office equipment', 'ASSET', false, false),
 (UUID(), '2000', 'Accounts payable', 'LIABILITY', false, false),
 (UUID(), '2100', 'Commissions payable', 'LIABILITY', false, false),
 (UUID(), '2200', 'Client refunds payable', 'LIABILITY', false, false),
 (UUID(), '2300', 'Taxes payable', 'LIABILITY', false, false),
 (UUID(), '2400', 'Loans payable', 'LIABILITY', false, false),
 (UUID(), '3000', 'Owner''s capital', 'EQUITY', false, false),
 (UUID(), '3100', 'Retained earnings', 'EQUITY', false, false),
 (UUID(), '4000', 'Service fees: Work Abroad', 'INCOME', false, false),
 (UUID(), '4010', 'Service fees: Study Abroad', 'INCOME', false, false),
 (UUID(), '4020', 'Service fees: Visa Processing', 'INCOME', false, false),
 (UUID(), '4100', 'Other income', 'INCOME', false, false),
 (UUID(), '4900', 'Refunds to clients', 'INCOME', true, false),
 (UUID(), '5000', 'Consultant commissions', 'EXPENSE', false, false),
 (UUID(), '5100', 'Salaries and wages', 'EXPENSE', false, false),
 (UUID(), '5200', 'Rent', 'EXPENSE', false, false),
 (UUID(), '5300', 'Utilities and internet', 'EXPENSE', false, false),
 (UUID(), '5400', 'Marketing and advertising', 'EXPENSE', false, false),
 (UUID(), '5500', 'Office supplies', 'EXPENSE', false, false),
 (UUID(), '5600', 'Bank and mobile money charges', 'EXPENSE', false, false),
 (UUID(), '5700', 'Travel and transport', 'EXPENSE', false, false),
 (UUID(), '5800', 'Software and IT services', 'EXPENSE', false, false),
 (UUID(), '5900', 'Other expenses', 'EXPENSE', false, false);--> statement-breakpoint
INSERT IGNORE INTO currencies (code, name) VALUES ('RWF', 'Rwandan franc'), ('USD', 'US dollar'), ('EUR', 'Euro'), ('GBP', 'Pound sterling');
