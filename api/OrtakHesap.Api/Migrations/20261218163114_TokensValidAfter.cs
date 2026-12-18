using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace OrtakHesap.Api.Migrations
{
    /// <inheritdoc />
    public partial class TokensValidAfter : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "TokensValidAfter",
                table: "Users",
                type: "TEXT",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "TokensValidAfter",
                table: "Users");
        }
    }
}
