using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace OrtakHesap.Api.Migrations.Postgres
{
    /// <inheritdoc />
    public partial class ShareCents : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<long>(
                name: "ShareCents",
                table: "Participants",
                type: "bigint",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ShareCents",
                table: "Participants");
        }
    }
}
