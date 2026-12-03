const express = require("express");
const { authMiddleware } = require("../middleware/authMiddleware");
const connectionsController = require("../controllers/connectionsController");
const explorerController = require("../controllers/databaseExplorerController");
const queryExecutionController = require("../controllers/queryExecutionController");
const queryPlanController = require("../controllers/queryPlanController");
const sqlAnalysisController = require("../controllers/sqlAnalysisController");
const sqlOptimizationController = require("../controllers/sqlOptimizationController");
const queryComparisonController = require("../controllers/queryComparisonController");
const indexAdvisorController = require("../controllers/indexAdvisorController");

const router = express.Router();

router.use(authMiddleware);
router.post("/test", connectionsController.testConnection);
router.post("/", connectionsController.saveConnection);
router.get("/", connectionsController.getConnections);
router.get("/:id/schemas", explorerController.getSchemas);
router.get("/:id/tables", explorerController.getTables);
router.get("/:id/tables/:tableName/columns", explorerController.getColumns);
router.get("/:id/tables/:tableName/constraints", explorerController.getConstraints);
router.get("/:id/tables/:tableName/indexes", explorerController.getIndexes);
router.get("/:id/tables/:tableName/rows", explorerController.getRows);
router.post("/:id/query/execute", queryExecutionController.execute);
router.post("/:id/query/plan", queryPlanController.getPlan);
router.post("/:id/query/analyze", sqlAnalysisController.analyze);
router.post("/:id/query/optimize", sqlOptimizationController.optimize);
router.post("/:id/query/compare", queryComparisonController.compare);
router.post("/:id/query/index-advisor", indexAdvisorController.recommend);
router.get("/:id", connectionsController.getConnection);
router.delete("/:id", connectionsController.deleteConnection);

module.exports = router;
