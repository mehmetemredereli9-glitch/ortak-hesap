using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace OrtakHesap.Api.Migrations.Postgres
{
    /// <inheritdoc />
    public partial class HarcamaIndeksleri : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Expenses_GroupId",
                table: "Expenses");

            migrationBuilder.CreateIndex(
                name: "IX_Expenses_Fisli",
                table: "Expenses",
                column: "GroupId",
                filter: "\"Receipt\" IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_Expenses_GroupId_Date",
                table: "Expenses",
                columns: new[] { "GroupId", "Date" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Expenses_Fisli",
                table: "Expenses");

            migrationBuilder.DropIndex(
                name: "IX_Expenses_GroupId_Date",
                table: "Expenses");

            migrationBuilder.CreateIndex(
                name: "IX_Expenses_GroupId",
                table: "Expenses",
                column: "GroupId");
        }
    }
}
